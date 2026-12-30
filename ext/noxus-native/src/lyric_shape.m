#import <AppKit/AppKit.h>
#import <CoreText/CoreText.h>

// CG coordinates and NSH window bounds share the top-left of the main display.
// Only report containment, including while the lyrics pass clicks through.
bool noxus_hovering_lyrics(double x, double y, double width, double height) {
    CGEventRef event = CGEventCreate(NULL);
    if (!event) return false;
    CGPoint point = CGEventGetLocation(event);
    CFRelease(event);
    return CGRectContainsPoint(CGRectMake(x,y,width,height),point);
}

// UTF-16 indices match both JS strings and the original lyric clock. Keep
// CoreText's visual coordinates even when a fallback font changes mid-run.
char *noxus_lyric_shape(const char *utf8, const char *family, double size, int weight, bool rtl) {
    @autoreleasepool {
        NSString *text = [NSString stringWithUTF8String:utf8];
        NSString *name = [NSString stringWithUTF8String:family];
        NSFontWeight weights[] = { NSFontWeightUltraLight, NSFontWeightThin, NSFontWeightLight,
            NSFontWeightRegular, NSFontWeightMedium, NSFontWeightSemibold, NSFontWeightBold,
            NSFontWeightHeavy, NSFontWeightBlack };
        NSFontWeight w = weights[MIN(8, MAX(0, (weight + 50) / 100 - 1))];
        NSFont *font = nil;
        if (name.length) {
            NSFontDescriptor *desc = [NSFontDescriptor fontDescriptorWithFontAttributes:@{
                NSFontFamilyAttribute: name, NSFontTraitsAttribute: @{NSFontWeightTrait: @(w)}
            }];
            font = [NSFont fontWithDescriptor:desc size:size] ?: [NSFont fontWithName:name size:size];
        }
        if (!font) font = [NSFont systemFontOfSize:size weight:w];
        NSMutableParagraphStyle *style = [NSMutableParagraphStyle new];
        style.baseWritingDirection = rtl ? NSWritingDirectionRightToLeft : NSWritingDirectionLeftToRight;
        NSAttributedString *s = [[NSAttributedString alloc] initWithString:text
            attributes:@{NSFontAttributeName:font, NSParagraphStyleAttributeName:style}];
        CTLineRef line = CTLineCreateWithAttributedString((__bridge CFAttributedStringRef)s);
        if (!line) return NULL;
        NSMutableDictionary<NSNumber *, NSArray *> *clusters = [NSMutableDictionary dictionary];
        for (id obj in (__bridge NSArray *)CTLineGetGlyphRuns(line)) {
            CTRunRef run = (__bridge CTRunRef)obj;
            BOOL reverse = (CTRunGetStatus(run) & kCTRunStatusRightToLeft) != 0;
            CTFontRef face = CFDictionaryGetValue(CTRunGetAttributes(run), kCTFontAttributeName);
            CFIndex n = CTRunGetGlyphCount(run);
            for (CFIndex i = 0; i < n; i++) {
                CFIndex index;
                CGPoint pos;
                CGSize advance;
                CFRange range = CFRangeMake(i, 1);
                CTRunGetStringIndices(run, range, &index);
                if (index < 0 || index >= (CFIndex)text.length) continue;
                CTRunGetPositions(run, range, &pos);
                CTRunGetAdvances(run, range, &advance);
                if (advance.width <= 0) continue;
                // Core Text can give a zero-width mark a positive positioning
                // adjustment. It is still part of the preceding shaped glyph,
                // including when that glyph spans two Arabic letters.
                NSRange cluster = [text rangeOfComposedCharacterSequenceAtIndex:index];
                if (face && cluster.location < (NSUInteger)index &&
                    [NSCharacterSet.nonBaseCharacterSet characterIsMember:[text characterAtIndex:index]]) {
                    CGGlyph glyph;
                    CTRunGetGlyphs(run, range, &glyph);
                    if (CTFontGetAdvancesForGlyphs(face, kCTFontOrientationHorizontal, &glyph, NULL, 1) == 0)
                        continue;
                }
                NSNumber *start = @(cluster.location);
                NSArray *old = clusters[start];
                double x = pos.x, end = x + advance.width;
                if (old) {
                    x = MIN(x, [old[1] doubleValue]);
                    end = MAX(end, [old[2] doubleValue]);
                }
                clusters[start] = @[start, @(x), @(end), @(reverse)];
            }
        }
        CFRelease(line);
        NSArray *keys = [clusters.allKeys sortedArrayUsingSelector:@selector(compare:)];
        NSData *json = [NSJSONSerialization dataWithJSONObject:[clusters objectsForKeys:keys notFoundMarker:@[]]
                                                       options:0 error:NULL];
        return json ? strndup(json.bytes, json.length) : NULL;
    }
}

// CoreText can enumerate the installed families on a background thread.
char *noxus_system_families(void) {
    @autoreleasepool {
        NSArray *families = CFBridgingRelease(CTFontManagerCopyAvailableFontFamilyNames());
        NSString *names = [[families sortedArrayUsingSelector:@selector(localizedStandardCompare:)] componentsJoinedByString:@"\n"];
        return names ? strdup(names.UTF8String) : NULL;
    }
}
