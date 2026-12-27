#[derive(Clone, Copy, Debug)]
pub struct Bounds {
    pub left: f64,
    pub top: f64,
    pub right: f64,
    pub bottom: f64,
}

/// Builds the foreground window's top interaction strip in physical screen
/// coordinates. Notch keeps the established 66-DIP depth; floating Dynamic
/// Island mode extends only far enough to cover its measured island hit areas.
pub fn top_band_bounds(
    foreground: Bounds,
    monitor: Bounds,
    island_bounds: &[Bounds],
    scale: f64,
    dynamic_island: bool,
) -> Option<Bounds> {
    let top = foreground.top.max(monitor.top);
    let left = foreground.left.max(monitor.left);
    let right = foreground.right.min(monitor.right);
    let fixed_bottom = top + 66.0 * scale.max(0.1);
    let island_bottom = island_bounds
        .iter()
        .map(|bounds| bounds.bottom)
        .fold(top, f64::max);
    let desired_bottom = if dynamic_island {
        fixed_bottom.max(island_bottom)
    } else {
        fixed_bottom
    };
    let bottom = desired_bottom.min(foreground.bottom).min(monitor.bottom);
    (left < right && top < bottom).then_some(Bounds {
        left,
        top,
        right,
        bottom,
    })
}

impl Bounds {
    fn contains(self, x: f64, y: f64) -> bool {
        x >= self.left && x <= self.right && y >= self.top && y <= self.bottom
    }

    pub fn intersects(self, other: Self) -> bool {
        self.left < other.right
            && self.right > other.left
            && self.top < other.bottom
            && self.bottom > other.top
    }
}

#[derive(Default)]
pub struct Avoidance {
    hidden: bool,
    manual: bool,
    held_last: bool,
    outside_since: Option<u64>,
    reveal_until: u64,
}

pub struct Input {
    pub now: u64,
    pub over_group: bool,
    pub in_top_region: bool,
    pub entered_from_side: bool,
    pub auto: bool,
    pub held: bool,
    pub mouse_down: bool,
    pub blocked: bool,
    pub reveal: bool,
    pub restore_delay: u64,
}

impl Avoidance {
    pub fn is_hidden(&self) -> bool {
        self.hidden
    }

    pub fn automatic_hide(&self) -> bool {
        self.hidden && !self.manual
    }
    pub fn update(&mut self, input: Input) -> bool {
        let Input {
            now,
            over_group,
            in_top_region,
            entered_from_side,
            auto,
            held,
            mouse_down,
            blocked,
            reveal,
            restore_delay,
        } = input;
        let started_hold = held && !self.held_last;
        self.held_last = held;

        if reveal || blocked {
            if reveal {
                self.reveal_until = now + 700;
            }
            self.hidden = false;
            self.manual = false;
            self.outside_since = None;
            return false;
        }

        if started_hold {
            self.manual = true;
            self.hidden = true;
        }
        if self.hidden {
            if (self.manual && held) || mouse_down || over_group || (!self.manual && in_top_region)
            {
                self.outside_since = None;
            } else if now.saturating_sub(*self.outside_since.get_or_insert(now)) >= restore_delay {
                self.hidden = false;
                self.manual = false;
                self.outside_since = None;
            }
            return self.hidden;
        }

        if auto && now >= self.reveal_until && over_group && in_top_region && entered_from_side {
            self.hidden = true;
            self.manual = false;
        }
        self.hidden
    }
}

/// Returns true only when the pointer path crosses a capsule's left or right
/// edge. Checking the whole path (rather than requiring the previous sample to
/// be inside the capsule's vertical span) keeps diagonal and fast movements
/// reliable while excluding approaches that enter through the top or bottom.
pub fn entered_bounds_from_side(
    bounds: &[Bounds],
    previous: Option<(f64, f64)>,
    current: Option<(f64, f64)>,
) -> bool {
    let Some((previous_x, previous_y)) = previous else {
        return false;
    };
    let Some((current_x, current_y)) = current else {
        return false;
    };
    bounds.iter().any(|bound| {
        let crosses_side = |edge: f64| {
            let t = (edge - previous_x) / (current_x - previous_x);
            let y_at_edge = previous_y + t * (current_y - previous_y);
            (0.0..=1.0).contains(&t) && (bound.top..=bound.bottom).contains(&y_at_edge)
        };

        (previous_x < bound.left && current_x >= bound.left && crosses_side(bound.left))
            || (previous_x > bound.right && current_x <= bound.right && crosses_side(bound.right))
    })
}

pub fn cursor_in_band(band: Option<Bounds>, cursor: Option<(f64, f64)>) -> bool {
    band.zip(cursor).is_some_and(|(b, (x, y))| b.contains(x, y))
}
