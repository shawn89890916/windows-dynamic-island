use crate::pdh::{Counter, Query};
use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
pub struct Monitor {
    query: Query,
    cpu: Counter,
    pub value: Option<(u8, Option<u8>)>,
}
impl Monitor {
    pub fn new() -> Option<Self> {
        let query = Query::open()?;
        let cpu = query
            .add(r"\Processor Information(_Total)\% Processor Utility")
            .or_else(|| query.add(r"\Processor(_Total)\% Processor Time"))?;
        query.collect();
        Some(Self {
            query,
            cpu,
            value: None,
        })
    }
    pub fn sample(&mut self) -> bool {
        let next = self
            .query
            .collect()
            .then(|| self.cpu.value())
            .flatten()
            .filter(|v| v.is_finite())
            .map(|v| {
                let mut status = MEMORYSTATUSEX {
                    dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32,
                    ..Default::default()
                };
                let memory = unsafe { GlobalMemoryStatusEx(&mut status) }
                    .ok()
                    .map(|_| status.dwMemoryLoad.min(100) as u8);
                (v.round().clamp(0., 100.) as u8, memory)
            });
        std::mem::replace(&mut self.value, next) != next
    }
}
pub fn color(percent: u8) -> u32 {
    match percent {
        85.. => 0xff453a,
        60.. => 0xff9f0a,
        _ => 0x30d158,
    }
}
