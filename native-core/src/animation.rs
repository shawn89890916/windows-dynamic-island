//! Motion's underdamped island presets, in logical pixels and seconds.
//! Analytical sampling avoids integrating once per refresh interval.
#[derive(Clone, Copy, Debug)]
pub struct Spring {
    decay: f64,
    frequency: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Transition {
    Shell,
    ExpandWidth,
    ExpandHeight,
    ExpandRadius,
    Collapse,
    Avoidance,
}

impl Transition {
    pub fn spring(self, notch: bool) -> Spring {
        use Transition::*;
        let (k, c, m): (f64, f64, f64) = match (self, notch) {
            (Shell, true) => (420., 34., 0.9),
            (Shell, false) => (380., 29., 0.9),
            (ExpandWidth, true) => (400., 25., 0.85),
            (ExpandWidth, false) => (380., 22., 0.85),
            (ExpandHeight, true) => (330., 23., 0.92),
            (ExpandHeight, false) => (315., 20., 0.92),
            (ExpandRadius, true) => (360., 25., 0.88),
            (ExpandRadius, false) => (350., 22., 0.88),
            (Collapse, true) => (420., 33., 0.84),
            (Collapse, false) => (410., 31., 0.84),
            (Avoidance, _) => (420., 28., 0.85),
        };
        let decay = c / (2. * m);
        Spring {
            decay,
            frequency: (k / m - decay * decay).sqrt(),
        }
    }
}

#[derive(Debug, Clone, Copy)]
pub struct Axis {
    pub value: f64,
    velocity: f64,
    target: f64,
    spring: Spring,
    pin_top: bool,
}

impl Axis {
    pub fn resting(value: f64) -> Self {
        Self {
            value,
            velocity: 0.,
            target: value,
            spring: Transition::Shell.spring(false),
            pin_top: false,
        }
    }
    pub fn moving(&self) -> bool {
        self.value != self.target || self.velocity != 0.
    }
    pub fn retarget(
        &mut self,
        target: f64,
        transition: Transition,
        notch: bool,
        reduced_motion: bool,
    ) {
        self.spring = transition.spring(notch);
        self.pin_top = notch && transition == Transition::Avoidance;
        self.target = if self.pin_top { target.min(0.) } else { target };
        if reduced_motion {
            self.settle();
        }
    }
    fn settle(&mut self) {
        self.value = self.target;
        self.velocity = 0.;
    }
    pub fn advance(&mut self, elapsed: std::time::Duration) {
        if !self.moving() || elapsed.is_zero() {
            return;
        }
        let t = elapsed.as_secs_f64();
        let Spring {
            decay,
            frequency: w,
        } = self.spring;
        let a = self.value - self.target;
        let b = (self.velocity + decay * a) / w;
        let (sin, cos) = (w * t).sin_cos();
        let envelope = (-decay * t).exp();
        let delta = envelope * (a * cos + b * sin);
        self.value = self.target + delta;
        self.velocity = envelope * w * (b * cos - a * sin) - decay * delta;
        if self.pin_top && self.value > 0. {
            self.value = 0.;
            self.velocity = 0.;
        }
        if delta.abs() < 0.005 && self.velocity.abs() < 0.05 {
            self.settle();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;
    #[test]
    fn physical_time_matches_across_refresh_rates() {
        for hz in [60, 120, 144] {
            let mut axis = Axis::resting(140.);
            axis.retarget(570., Transition::ExpandWidth, false, false);
            let mut reference = axis;
            reference.advance(Duration::from_millis(250));
            for _ in 0..hz / 4 {
                axis.advance(Duration::from_secs_f64(1. / hz as f64));
            }
            assert!((axis.value - reference.value).abs() < 0.0001);
            axis.retarget(140., Transition::Collapse, false, false);
            axis.advance(Duration::from_secs(60));
            assert!(!axis.moving());
            assert_eq!(axis.value, 140.);
        }
    }
    #[test]
    fn interrupted_reveal_pins_only_attached_notch() {
        for notch in [false, true] {
            let mut y = Axis::resting(0.);
            let mut peak = 0.0_f64;
            for frame in 0..300 {
                if [0, 12, 24, 36].contains(&frame) {
                    let previous = y.value;
                    y.retarget(
                        if frame % 24 == 0 { -64. } else { 0. },
                        Transition::Avoidance,
                        notch,
                        false,
                    );
                    assert_eq!(previous, y.value);
                }
                y.advance(Duration::from_secs_f64(1. / 144.));
                peak = peak.max(y.value);
            }
            assert_eq!(peak > 0., !notch);
            assert!(!y.moving());
        }
    }
    #[test]
    fn reduced_motion_cancels_a_running_animation() {
        let mut y = Axis::resting(8.);
        y.retarget(38., Transition::Shell, true, false);
        y.advance(Duration::from_millis(60));
        y.retarget(8., Transition::Collapse, true, true);
        assert_eq!(y.value, 8.);
        assert!(!y.moving());
    }
}
