const RESUME_MS: i32 = 3_000;

#[derive(PartialEq, Eq)]
enum State {
    Following,
    Dragging,
    Browsing,
}

/// Owns the playback lyric viewport's follow policy, one instance per viewport.
#[nsh_core::prelude::class]
pub struct LyricFollow {
    state: State,
}

#[nsh_core::prelude::class]
impl LyricFollow {
    /// Start by following the active lyric.
    pub fn new() -> Self {
        Self {
            state: State::Following,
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

    /// A different track always starts in follow mode.
    pub fn reset(&mut self) {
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
