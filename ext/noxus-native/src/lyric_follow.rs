const RESUME_MS: i32 = 3_000;

#[derive(PartialEq, Eq)]
enum State {
    Following,
    Dragging,
    Browsing,
    Seeking(u32),
}

/// Owns the playback lyric viewport's follow policy, one instance per viewport.
#[nsh_core::prelude::class]
pub struct LyricFollow {
    state: State,
    seek_token: u32,
    pending_seek: Option<u32>,
}

#[nsh_core::prelude::class]
impl LyricFollow {
    /// Start by following the active lyric.
    pub fn new() -> Self {
        Self {
            state: State::Following,
            seek_token: 0,
            pending_seek: None,
        }
    }

    /// Suspend following throughout a drag, even when the pointer rests.
    pub fn begin_drag(&mut self) {
        self.state = State::Dragging;
    }

    /// A drag was released. Arm a return; inertial motion may postpone it.
    pub fn end_drag(&mut self) -> i32 {
        if self.state == State::Dragging {
            self.state = State::Browsing;
        }
        self.motion()
    }

    /// Observe a deliberate wheel movement, not an animated programmatic scroll.
    pub fn wheel(&mut self) -> i32 {
        if self.state == State::Following {
            self.state = State::Browsing;
        }
        self.motion()
    }

    /// While browsing, return only after a quiet interval. Negative means no timer.
    pub fn motion(&self) -> i32 {
        if self.state == State::Browsing {
            RESUME_MS
        } else {
            -1
        }
    }

    /// Tell the viewport whether an incoming active line may move the list.
    pub fn following(&self) -> bool {
        self.state == State::Following
    }

    /// A quiet interval elapsed; resume only if a new drag has not begun.
    pub fn resume(&mut self) -> bool {
        if self.state != State::Browsing {
            return false;
        }
        self.reset();
        true
    }

    /// Hold the browsed viewport while the player confirms a lyric seek.
    /// Zero means an earlier request is still pending.
    pub fn begin_seek(&mut self) -> u32 {
        if self.pending_seek.is_some() {
            return 0;
        }
        self.seek_token = self.seek_token.wrapping_add(1).max(1);
        self.pending_seek = Some(self.seek_token);
        self.state = State::Seeking(self.seek_token);
        self.seek_token
    }

    /// Accept only the current request. A failure returns to timed browsing.
    pub fn finish_seek(&mut self, token: u32, confirmed: bool) -> bool {
        if self.pending_seek != Some(token) {
            return false;
        }
        self.pending_seek = None;
        if self.state != State::Seeking(token) {
            return false;
        }
        self.state = if confirmed {
            State::Following
        } else {
            State::Browsing
        };
        true
    }

    /// A different track always starts in follow mode.
    pub fn reset(&mut self) {
        self.pending_seek = None;
        self.state = State::Following;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn scrolling_from_code_does_not_enter_browse_mode() {
        let mut follow = LyricFollow::new();
        assert_eq!(follow.motion(), -1);
        assert!(!follow.resume());
        assert!(follow.following());
    }

    #[test]
    fn resting_drag_never_times_out_and_glide_postpones_return() {
        let mut follow = LyricFollow::new();
        follow.begin_drag();
        assert!(!follow.following());
        assert_eq!(follow.motion(), -1);
        assert!(!follow.resume());
        assert_eq!(follow.end_drag(), 3000);
        assert_eq!(follow.motion(), 3000);
        assert!(follow.resume());
        assert!(follow.following());
    }

    #[test]
    fn seek_holds_the_browsed_row_past_its_old_deadline() {
        let mut follow = LyricFollow::new();
        assert_eq!(follow.wheel(), 3000);
        let token = follow.begin_seek();
        assert_ne!(token, 0);
        assert_eq!(follow.begin_seek(), 0);
        assert!(!follow.resume());
        assert!(!follow.following());
        assert!(follow.finish_seek(token, true));
        assert!(follow.following());
    }

    #[test]
    fn a_stale_seek_cannot_take_over_a_new_track_or_drag() {
        let mut follow = LyricFollow::new();
        let old = follow.begin_seek();
        follow.reset();
        let current = follow.begin_seek();
        assert!(!follow.finish_seek(old, true));
        assert!(!follow.following());
        follow.begin_drag();
        assert_eq!(follow.begin_seek(), 0);
        assert!(!follow.finish_seek(current, true));
        assert!(!follow.resume());
        assert_ne!(follow.begin_seek(), 0);
    }

    #[test]
    fn failed_seek_restarts_the_browse_timer() {
        let mut follow = LyricFollow::new();
        let token = follow.begin_seek();
        assert!(follow.finish_seek(token, false));
        assert_eq!(follow.motion(), 3000);
        assert!(!follow.following());
    }

    #[test]
    fn wheel_only_browsing_and_track_change() {
        let mut follow = LyricFollow::new();
        assert_eq!(follow.wheel(), 3000);
        assert!(!follow.following());
        follow.reset();
        assert!(!follow.resume());
        assert_eq!(follow.motion(), -1);
        assert!(follow.following());
    }
}
