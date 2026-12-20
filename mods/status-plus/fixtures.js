// Recorded on a Mac (2026-11-14) for lib.test.js.

// vm_stat (2026-12-20)
export const VM_STAT = `Mach Virtual Memory Statistics: (page size of 16384 bytes)
Pages free:                                    77185.
Pages active:                                 162089.
Pages inactive:                               185025.
Pages speculative:                              2980.
Pages throttled:                                   0.
Pages wired down:                             176599.
Pages purgeable:                                  85.
"Translation faults":                    10600407901.
File-backed pages:                            223204.
Anonymous pages:                              126890.
Pages stored in compressor:                   846629.
Pages occupied by compressor:                 403595.
`;

// iostat -n 0 -w 1 -c 2: the first line is since the Mac started, the last is the second just gone.
export const IOSTAT = `      cpu    load average
 us sy id   1m   5m   15m
 24 11 65  5.67 12.35 12.83
 21 24 54  5.67 12.35 12.83
`;

// sysctl -n hw.memsize hw.ncpu kern.memorystatus_vm_pressure_level
export const SYSCTL = `17179869184
10
1
`;

export const SWAP = "total = 5120.00M  used = 3709.31M  free = 1410.69M  (encrypted)\n";

export const DF = `Filesystem   1024-blocks      Used Available Capacity iused      ifree %iused  Mounted on
/dev/disk3s5   482797652 437451252  14447236    97% 7514332 144472360    5%   /System/Volumes/Data
`;

export const BATT_ON = `Now drawing from 'Battery Power'
 -InternalBattery-0 (id=29884515)	72%; discharging; 8:21 remaining present: true
`;
export const BATT_AC = `Now drawing from 'AC Power'
 -InternalBattery-0 (id=29884515)	100%; charged; 0:00 remaining present: true
`;

// ps -axo pid=,ppid=,time=,comm=
export const PS = `    1     0  78:09.72 /sbin/launchd
  440     1  43:37.42 /usr/libexec/logd
 9940  9939   8:21.42 /Users/shoaib/Library/Application Support/Claude/claude-code/2.1.325/485fdac4332e/claude.app/Contents/MacOS/claude
`;
