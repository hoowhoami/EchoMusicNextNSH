use crate::catalog::execute;
use echo_api::{Request, module::search_suggest::Query};
use nsh_core::prelude::JsObject;
use serde_json::Value;

#[derive(JsObject)]
pub struct SearchTerm {
    text: String,
    reason: String,
}

#[derive(JsObject)]
pub struct SearchGroup {
    title: String,
    terms: Vec<SearchTerm>,
}

#[derive(JsObject)]
pub struct SearchDefaults {
    keyword: String,
    promotions: Vec<String>,
}

fn text(v: &Value) -> &str {
    v.as_str().unwrap_or_default().trim()
}

fn groups(value: &Value, hot: bool) -> Vec<SearchGroup> {
    let (rows, items, field) = if hot {
        (value, "keywords", "keyword")
    } else {
        (&value["groups"], "items", "text")
    };
    rows.as_array()
        .into_iter()
        .flatten()
        .filter_map(|row| {
            let title = text(&row["title"]);
            if !hot && title == "MV" {
                return None;
            }
            let terms: Vec<_> = row[items]
                .as_array()
                .into_iter()
                .flatten()
                .filter_map(|item| {
                    let term = text(&item[field]);
                    (!term.is_empty()).then(|| SearchTerm {
                        text: term.to_owned(),
                        reason: text(&item["reason"]).to_owned(),
                    })
                })
                .collect();
            (!terms.is_empty()).then(|| SearchGroup {
                title: title.to_owned(),
                terms,
            })
        })
        .collect()
}

pub async fn suggestions(keyword: String) -> Result<Vec<SearchGroup>, String> {
    let keyword = keyword.trim();
    if keyword.is_empty() {
        return Ok(vec![]);
    }
    let result = execute(|identity| {
        Ok(Request::SearchSuggest {
            identity,
            query: Query {
                keyword: keyword.to_owned(),
                album_limit: 10,
                correction_limit: 10,
                mv_limit: 10,
                music_limit: 10,
            },
        })
    })
    .await?;
    Ok(groups(&result, false))
}

pub async fn hot() -> Result<Vec<SearchGroup>, String> {
    let result =
        crate::catalog::verified(true, None, |identity| Ok(Request::SearchHot { identity }))
            .await?;
    Ok(groups(&result, true))
}

fn promotions(result: &Value) -> SearchDefaults {
    let rows = &result["promotions"];
    SearchDefaults {
        keyword: text(&rows[0]["main_title"]).to_owned(),
        promotions: rows
            .as_array()
            .into_iter()
            .flatten()
            .map(|row| {
                let subtitle = text(&row["subtitle"]);
                if subtitle.is_empty() {
                    text(&row["main_title"])
                } else {
                    subtitle
                }
            })
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .collect(),
    }
}
pub async fn defaults() -> Result<SearchDefaults, String> {
    let result = execute(|identity| Ok(Request::SearchDefault { identity })).await?;
    Ok(promotions(&result))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;
    #[test]
    fn search_presentation() {
        let hints = groups(
            &json!({"groups":[{"title":"MV","items":[{"text":"video"}]},{"title":"单曲","items":[{"text":" "},{"text":" 示例 "}]}]}),
            false,
        );
        assert_eq!(hints.len(), 1);
        assert_eq!(hints[0].terms[0].text, "示例");
        let hot = groups(
            &json!([{"title":"榜单","keywords":[{"keyword":"示例","reason":"新"}]}]),
            true,
        );
        assert_eq!(hot[0].terms[0].reason, "新");
        let defaults = promotions(
            &json!({"promotions":[{"main_title":"主题","subtitle":"推荐一"},{"main_title":"推荐二"}]}),
        );
        assert_eq!(defaults.keyword, "主题");
        assert_eq!(defaults.promotions, ["推荐一", "推荐二"]);
        assert!(promotions(&json!({})).keyword.is_empty());
    }
}
