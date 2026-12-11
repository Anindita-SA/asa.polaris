import { useState, useEffect } from 'react'
import { offlineSelect, offlineInsert, offlineUpdate, offlineDelete } from '../../lib/offlineApi'
import { useAuth } from '../../hooks/useAuth'
import { safeExternalUrl } from '../../lib/urlUtils'
import { ArrowLeft, Plus, X, BookOpen, Link as LinkIcon, Trash2, ChevronDown, Download, ExternalLink, Calendar, CheckCircle, Sparkles, ShieldCheck, Award, Cpu, Layers, Code, Globe, Filter } from 'lucide-react'
import TopicCard from './TopicCard'
import PracticeScoreTracker from './PracticeScoreTracker'

const IELTS_RESOURCES = [
  {
    name: 'ielts.org Official Free Practice Tests',
    badge: 'Official Exam Interface',
    desc: 'IELTS Progress Check free sample under "Free IELTS Practice Materials". Real computer-delivered exam format.',
    url: 'https://www.ielts.org/for-test-takers/sample-test-questions',
  },
  {
    name: 'British Council Road to IELTS',
    badge: 'Official Calibration',
    desc: 'Free samples for Reading/Listening/Writing with official body difficulty calibration.',
    url: 'https://takeielts.britishcouncil.org/take-ielts/prepare/free-ielts-practice-tests/road-to-ielts',
  },
  {
    name: 'Cambridge IELTS Books 17-19',
    badge: 'Retired Question Bank',
    desc: 'Actual retired-question banks examiners pull style from - single most accurate difficulty match.',
    url: null,
    note: 'PDFs widely available in study folder'
  },
  {
    name: 'IELTS Liz (ieltsliz.com)',
    badge: 'Structure & Question Banks',
    desc: 'Best for Writing Task 2 structure and Speaking Part 2/3 question banks (No random YouTube mocks).',
    url: 'https://ieltsliz.com',
  },
  {
    name: 'IDP IELTS Prepare App',
    badge: 'Computer-Delivered Mock',
    desc: 'Free tier full-length timed mocks in actual computer-delivered interface (on-screen typing & reading navigation).',
    url: 'https://ielts.idp.com/prepare/article-idp-ielts-prepare-app',
  },
]

const IELTS_SCHEDULE = [
  // Week 1: Diagnose & Habit Lock-in (Aug 31 - Sep 6)
  { date: '2026-08-31', week: 1, day: 'Mon', duration: '60m', slot: 'Deep Study Block', title: 'Diagnostic Timed Writing Test (Task 1 + Task 2)', focus: 'Full baseline writing test under exam conditions on computer in Deep Study block.', url: 'https://www.ielts.org/for-test-takers/sample-test-questions' },
  { date: '2026-09-01', week: 1, day: 'Tue', duration: '20m', slot: 'Deep Study Warm-up', title: 'Grammar Drill (Articles & Prepositions) + Blocker Setup', focus: '15-min daily grammar de-rusting for articles/prepositions + setup distraction blockers.', url: 'https://ieltsliz.com' },
  { date: '2026-09-02', week: 1, day: 'Wed', duration: '20m', slot: 'Deep Study Warm-up', title: 'Grammar Drill (Tense Consistency) + Spoken Fluency', focus: '15-min tense consistency drill + 10-min spoken fluency out loud.', url: 'https://ieltsliz.com' },
  { date: '2026-09-03', week: 1, day: 'Thu', duration: '30m', slot: 'Deep Work Block', title: 'On-Screen Typing & Word Count Adaptation', focus: 'Timed typing practice without paper crossing out; monitor on-screen word count.', url: 'https://ielts.idp.com/prepare/article-idp-ielts-prepare-app' },
  { date: '2026-09-04', week: 1, day: 'Fri', duration: '40m', slot: 'Deep Study Block', title: 'Week 1 Writing Audit against Band Descriptors', focus: 'Evaluate diagnostic essay against official band descriptors (TR, CC, LR, GRA).', url: 'https://takeielts.britishcouncil.org/take-ielts/prepare/free-ielts-practice-tests/road-to-ielts' },
  { date: '2026-09-05', week: 1, day: 'Sat', duration: '60m', slot: 'Weekend Downtime Slot', title: 'Graded Reading & Listening Sectional Mock', focus: 'Auto-graded timed sectional mock from Jan 2026 IELTS Online Tests collection.', url: 'https://ieltsonlinetests.com/collection/ielts-mock-test-2026-january' },
  { date: '2026-09-06', week: 1, day: 'Sun', duration: '45m', slot: 'Weekend Downtime Slot', title: 'Writing Error Analysis & Complex Sentence Refinement', focus: 'Analyze Week 1 writing mistakes & practice complex sentence structures.', url: 'https://ieltsliz.com' },

  // Week 2: Targeted Writing Reps & Computer Adaptation (Sep 7 - Sep 13)
  { date: '2026-09-07', week: 2, day: 'Mon', duration: '45m', slot: 'Deep Work Block', title: 'Timed Writing Rep #1 (Task 2 Focus) + Spoken Fluency', focus: '40-min computer Task 2 essay on coherence/transitions + 10m spoken fluency.', url: 'https://ieltsliz.com' },
  { date: '2026-09-08', week: 2, day: 'Tue', duration: '30m', slot: 'Deep Study Warm-up', title: 'Grammar Drill + Timed Writing Rep #2 (Task 1 Focus)', focus: '15-min grammar drill + 20-min computer Task 1 chart report.', url: 'https://takeielts.britishcouncil.org/take-ielts/prepare/free-ielts-practice-tests/road-to-ielts' },
  { date: '2026-09-09', week: 2, day: 'Wed', duration: '45m', slot: 'Deep Work Block', title: 'Timed Writing Rep #3 (Complex Sentence Structure Focus)', focus: 'Targeting 7 to 8+ jump via complex structures & paragraph cohesion.', url: 'https://ieltsliz.com' },
  { date: '2026-09-10', week: 2, day: 'Thu', duration: '25m', slot: 'Deep Study Slot', title: 'Spoken Fluency Drills (Accent Drift Guard)', focus: '10-15 min speaking out loud to keep fluency reflexes sharp against dialect drift.', url: 'https://ieltsliz.com' },
  { date: '2026-09-11', week: 2, day: 'Fri', duration: '45m', slot: 'Deep Study Block', title: 'Timed Writing Rep #4 + Error Review Log', focus: 'Timed computer writing rep + update writing error log.', url: 'https://ieltsonlinetests.com/collection/ielts-mock-test-2026-january' },
  { date: '2026-09-12', week: 2, day: 'Sat', duration: '90m', slot: 'Weekend Downtime Slot', title: 'Timed Writing + Reading Speed Drill (Dec 2025 Mock)', focus: 'Auto-graded Reading & Task 2 writing rep under timed conditions.', url: 'https://ieltsonlinetests.com/collection/ielts-mock-test-2025-december' },
  { date: '2026-09-13', week: 2, day: 'Sun', duration: '45m', slot: 'Weekend Downtime Slot', title: 'Writing Coherence Rewrite & Band Descriptor Audit', focus: 'Rewrite weak essay paragraphs focusing on logical flow & band 8+ vocabulary.', url: 'https://ieltsliz.com' },

  // Week 3: Advanced Reps & Complex Structure (Sep 14 - Sep 20)
  { date: '2026-09-14', week: 3, day: 'Mon', duration: '45m', slot: 'Deep Study Block', title: 'Timed Writing Rep #5 (Task 2 Coherence)', focus: 'Computer Task 2 essay focusing on paragraph logical progression.', url: 'https://ieltsliz.com' },
  { date: '2026-09-15', week: 3, day: 'Tue', duration: '30m', slot: 'Deep Study Warm-up', title: 'Grammar Drill + Spoken Fluency Maintenance', focus: '15-min grammar drill on collocations/prepositions + 10m speaking.', url: 'https://ieltsliz.com' },
  { date: '2026-09-16', week: 3, day: 'Wed', duration: '60m', slot: 'Deep Work Block', title: 'Combined Writing Simulation (Task 1 + Task 2 60m)', focus: 'Full 60-min computer writing simulation under strict exam timer.', url: 'https://ielts.idp.com/prepare/article-idp-ielts-prepare-app' },
  { date: '2026-09-17', week: 3, day: 'Thu', duration: '30m', slot: 'Deep Study Slot', title: 'Spoken Fluency + Reading Passage Timing Drill', focus: '10m speaking out loud + 20m reading passage timing.', url: 'https://takeielts.britishcouncil.org/take-ielts/prepare/free-ielts-practice-tests/road-to-ielts' },
  { date: '2026-09-18', week: 3, day: 'Fri', duration: '45m', slot: 'Deep Study Block', title: 'Timed Writing Rep #6 + Error Log Review', focus: 'Review past writing mistakes; rewrite weak paragraphs.', url: 'https://ieltsonlinetests.com/collection/ielts-mock-test-2025-december' },
  { date: '2026-09-19', week: 3, day: 'Sat', duration: '120m', slot: 'Weekend Downtime Slot', title: 'Full Sectional Drill (Listening + Reading + Writing)', focus: 'Auto-graded Nov 2025 mock set covering Listening audio & Reading passages.', url: 'https://ieltsonlinetests.com/collection/ielts-mock-test-2025-november' },
  { date: '2026-09-20', week: 3, day: 'Sun', duration: '60m', slot: 'Weekend Downtime Slot', title: 'Deep Mistake Log Audit & Transition Words Polish', focus: 'Review error log before Week 4 full simulation mocks.', url: 'https://ieltsliz.com' },

  // Week 4: Full Simulation & Polish (Sep 21 - Sep 27)
  { date: '2026-09-21', week: 4, day: 'Mon', duration: '150m', slot: 'Deep Work Block', title: 'Full Computer Mock Test #1 (All Sections Timed)', focus: 'Full simulation test on computer interface under exam conditions.', url: 'https://ieltsonlinetests.com/collection/ielts-mock-test-2025-november' },
  { date: '2026-09-22', week: 4, day: 'Tue', duration: '45m', slot: 'Deep Study Slot', title: 'Deep Review of Mock #1 Writing & Error Log', focus: 'Review Mock #1 writing specifically before producing new essays.', url: 'https://ieltsliz.com' },
  { date: '2026-09-23', week: 4, day: 'Wed', duration: '150m', slot: 'Deep Work Block', title: 'Full Computer Mock Test #2 (All Sections Timed)', focus: 'Full simulation test #2 on computer interface under exam conditions.', url: 'https://ieltsonlinetests.com/collection/ielts-mock-test-2025-october' },
  { date: '2026-09-24', week: 4, day: 'Thu', duration: '45m', slot: 'Deep Study Slot', title: 'Deep Review of Mock #2 Writing & Error Log', focus: 'Review Mock #2 writing & identify final recurring error patterns.', url: 'https://ieltsliz.com' },
  { date: '2026-09-25', week: 4, day: 'Fri', duration: '30m', slot: 'Deep Study Block', title: 'Computer Interface & On-Screen Shortcut Polish', focus: 'Final drill of split-screen reading, on-screen text highlighting & shortcuts.', url: 'https://www.ielts.org/for-test-takers/sample-test-questions' },
  { date: '2026-09-26', week: 4, day: 'Sat', duration: '90m', slot: 'Weekend Downtime Slot', title: 'Light Simulation Warm-up & Speaking Part 2/3 Cue Cards', focus: 'Practice Speaking Part 2 cue cards & Part 3 abstract questions out loud.', url: 'https://ieltsliz.com' },
  { date: '2026-09-27', week: 4, day: 'Sun', duration: '45m', slot: 'Weekend Downtime Slot', title: 'Final Writing Mistake Log Summary & Strategy Review', focus: 'Synthesize final key takeaways from error log into a 1-page cheat sheet.', url: 'https://ieltsliz.com' },

  // Final Polish Week (Sep 28 - Oct 3)
  { date: '2026-09-28', week: 5, day: 'Mon', duration: '30m', slot: 'Deep Study Slot', title: 'Writing Mistake Log & Grammar Cheat Sheet Review', focus: 'Review compiled error log and grammar rules. No heavy essay writing.', url: 'https://ieltsliz.com' },
  { date: '2026-09-29', week: 5, day: 'Tue', duration: '20m', slot: 'Deep Study Warm-up', title: 'Spoken Fluency Light Warm-up', focus: '10-15 min light spoken warm-up to keep fluency loose.', url: 'https://ieltsliz.com' },
  { date: '2026-09-30', week: 5, day: 'Wed', duration: '20m', slot: 'Deep Study Slot', title: 'Reading & Listening On-Screen Strategy Check', focus: 'Light review of exam strategy and key rules.', url: 'https://www.ielts.org/for-test-takers/sample-test-questions' },
  { date: '2026-10-01', week: 5, day: 'Thu', duration: '15m', slot: 'Downtime Slot', title: 'Mental Prep & Rest (No Heavy Mocks)', focus: 'Rest brain and review exam timing strategy.', url: 'https://www.ielts.org/for-test-takers/sample-test-questions' },
  { date: '2026-10-02', week: 5, day: 'Fri', duration: '15m', slot: 'Downtime Slot', title: 'Passport & Exam Logistics Checklist', focus: 'Confirm test center location, ID passport, and time.', url: 'https://www.ielts.org/for-test-takers/sample-test-questions' },
  { date: '2026-10-03', week: 5, day: 'Sat', duration: '180m', slot: 'OFFICIAL EXAM DAY', title: 'OFFICIAL EXAM DAY: IELTS Computer-Based Test', focus: 'Official IELTS Exam Day! Target Band 8.0+', url: 'https://www.ielts.org/for-test-takers/sample-test-questions' },
]

const GRADED_MOCK_TESTS = [
  {
    id: 'cambridge_20',
    title: 'Cambridge IELTS Book 20',
    badge: 'Official Practice',
    desc: 'Latest official Cambridge IELTS practice tests. Highly recommended for accuracy.',
    url: 'https://practicepteonline.com/official-ielts-tests-book-20/',
  },
  {
    id: 'cambridge_19',
    title: 'Cambridge IELTS Book 19',
    badge: 'Official Practice',
    desc: 'Official Cambridge IELTS practice tests.',
    url: 'https://practicepteonline.com/official-ielts-book-19/',
  },
  {
    id: 'cambridge_18',
    title: 'Cambridge IELTS Book 18',
    badge: 'Official Practice',
    desc: 'Official Cambridge IELTS practice tests.',
    url: 'https://practicepteonline.com/official-ielts-tests-book-18/',
  },
  {
    id: 'cambridge_17',
    title: 'Cambridge IELTS Book 17',
    badge: 'Official Practice',
    desc: 'Official Cambridge IELTS practice tests.',
    url: 'https://practicepteonline.com/official-ielts-tests-book-17/',
  },
  {
    id: 'cambridge_16',
    title: 'Cambridge IELTS Book 16',
    badge: 'Official Practice',
    desc: 'Official Cambridge IELTS practice tests.',
    url: 'https://practicepteonline.com/official-ielts-tests-book-16/',
  },
  {
    id: 'cambridge_11_15',
    title: 'Cambridge IELTS Books 11-15',
    badge: 'Official Practice Archive',
    desc: 'Older official Cambridge IELTS practice tests for extra drills.',
    url: 'https://practicepteonline.com/cambridge-ielts-1-13-tests/',
  },
]

const makeGCalUrl = (item) => {
  const startIso = `${item.date.replace(/-/g, '')}T180000`
  const endMin = item.duration === '45m' ? '184500' : item.duration === '30m' ? '183000' : '182500'
  const endIso = `${item.date.replace(/-/g, '')}T${endMin}`
  const text = encodeURIComponent(`IELTS 2026: ${item.title}`)
  const details = encodeURIComponent(`IELTS 2026 4-Week Sprint (Polaris Schedule)\nFocus: ${item.focus}\nDuration: ${item.duration}\nResource: ${item.url || 'Cambridge IELTS Books 17-19'}\n\nNote: Skip random YouTube mocks, use verified 2026 official materials.`)
  return `https://calendar.google.com/calendar/r/eventedit?text=${text}&details=${details}&dates=${startIso}/${endIso}&ctz=Asia/Kolkata`
}

const EMBEDDED_PILLARS = [
  {
    pillar: 'Pillar 1',
    title: 'Embedded C & Memory Architecture',
    hours: '22h (M1 & M2)',
    focus: 'Bitwise macros, pointer arithmetic, custom libc, struct padding',
    description: 'Master low-level register manipulation, Brian Kernighan algorithm, storage classes, volatile qualifiers, endianness detection, and cache-line struct alignment.',
  },
  {
    pillar: 'Pillar 2',
    title: 'Bare-Metal Microcontrollers & Protocols',
    hours: '25h (M3 & M5)',
    focus: 'GPIO topologies, timers/PWM, UART/SPI/I2C/CAN, NVIC, FreeRTOS',
    description: 'Hardware electrical interfaces, Nyquist ADC sampling, protocol timing modes, Cortex-M NVIC preemption priorities, RMS/EDF scheduling, and FreeRTOS task synchronization.',
  },
  {
    pillar: 'Pillar 3',
    title: 'Project-Driven Systems Programming in C',
    hours: '27h (M4 & M7)',
    focus: 'UNIX shell, sbrk memory allocator, ring buffer, epoll socket server',
    description: 'Build real systems software from scratch: shell with job control, first-fit heap allocator, lock-free circular buffer, table-driven state machine, and non-blocking TCP server.',
  },
  {
    pillar: 'Pillar 4',
    title: 'Embedded Linux & Device Drivers',
    hours: '24h (M6 & M8)',
    focus: 'U-Boot, kernel syscalls, character drivers, split IRQs, Yocto',
    description: 'Linux kernel space boundaries, character device file operations, top/bottom half interrupt deferral, cross-compilation toolchains, and technical interview drills.',
  },
]

const EMBEDDED_SOURCE_REPOS = [
  {
    title: 'Project-Based Tutorials in C',
    author: 'nCally',
    badge: 'Systems Software',
    description: 'Practical systems programming in pure C: UNIX shell, heap allocators, socket servers, virtual machine emulators, and state machines.',
    url: 'https://github.com/nCally/Project-Based-Tutorials-in-C',
  },
  {
    title: 'theEmbeddedNewTestament',
    author: 'George Li (theEmbeddedGeorge)',
    badge: 'Hardware & Protocols',
    description: 'Microcontroller hardware fundamentals, bus protocols (UART, SPI, I2C, CAN), ARM Cortex-M NVIC, and hardware debugging.',
    url: 'https://github.com/theEmbeddedGeorge/theEmbeddedNewTestament',
    liveSite: 'https://theembeddednewtestament.github.io/',
  },
  {
    title: 'TheEmbeDEADInterview',
    author: 'Sunil Vaghela (imsunilvaghela)',
    badge: 'Embedded Linux & RTOS',
    description: 'Technical interview prep covering Linux kernel architecture, character device drivers, POSIX IPC, FreeRTOS, and Yocto/Buildroot.',
    url: 'https://github.com/imsunilvaghela/TheEmbeDEADInterview',
  },
  {
    title: 'Embedded_SWE_Prep',
    author: 'srnvl',
    badge: 'Firmware Drills',
    description: 'Embedded software coding problems, bit manipulation tricks, runtime endianness detection/conversion, and struct padding rules.',
    url: 'https://github.com/srnvl/Embedded_SWE_Prep',
  },
]

const EMBEDDED_MODULE_FILTERS = [
  { id: 0, label: 'All (56)', shortName: 'All' },
  { id: 1, label: 'M1: C Mastery', shortName: 'M1: C Mastery' },
  { id: 2, label: 'M2: Low-Level', shortName: 'M2: Low-Level' },
  { id: 3, label: 'M3: Hardware', shortName: 'M3: Hardware' },
  { id: 4, label: 'M4: Systems 1', shortName: 'M4: Systems 1' },
  { id: 5, label: 'M5: RTOS', shortName: 'M5: RTOS' },
  { id: 6, label: 'M6: Linux Drivers', shortName: 'M6: Linux Drivers' },
  { id: 7, label: 'M7: Systems 2', shortName: 'M7: Systems 2' },
  { id: 8, label: 'M8: Interview Drills', shortName: 'M8: Interview Drills' },
]

const FOUNDATIONAL_TRACKS = [
  {
    track: 'Track 1',
    title: 'Philosophy',
    hours: '25h',
    axiom: 'Learn how to think, not just what to think',
    focus: 'Russell, Yale PHIL 176, Stanford Encyclopedia of Philosophy',
    description: 'Epistemology, appearance vs reality, personal identity over time, and rational analysis of mortality and meaning.',
  },
  {
    track: 'Track 2',
    title: 'Economics',
    hours: '25h',
    axiom: 'Learn to see incentives in everything',
    focus: 'Harford, MRU Microeconomics, CORE Econ',
    description: 'Price discrimination, asymmetric information, market power, externalities, and empirical growth trajectories.',
  },
  {
    track: 'Track 3',
    title: 'Art History',
    hours: '25h',
    axiom: 'Learn to read visual culture like a text',
    focus: 'Gombrich, Smarthistory, The Met Collection',
    description: 'Visual language from classical antiquity through Renaissance perspective, Baroque drama, and modern abstraction.',
  },
  {
    track: 'Track 4',
    title: 'Physics',
    hours: '25h',
    axiom: 'Learn the fundamental operating rules of nature',
    focus: 'Feynman, PBS Space Time, PhET Simulations',
    description: 'Atoms in motion, fundamental forces, conservation of energy, relativistic gravitation, and quantum probability.',
  },
  {
    track: 'Track 5',
    title: 'History',
    hours: '25h',
    axiom: 'Understand how the present became possible',
    focus: 'Gombrich, Yale HIST 210, World History Encyclopedia',
    description: 'Civilizational rise and transformation, late Roman transition, Byzantium, early Islam, and trade networks.',
  },
  {
    track: 'Track 6',
    title: 'Mathematics',
    hours: '25h',
    axiom: 'Learn to recognize patterns and prove things',
    focus: 'Strogatz, 3Blue1Brown, Project Euler',
    description: 'Number theory, algebraic relations, calculus foundations, geometric linear algebra, and computational insights.',
  },
  {
    track: 'Track 7',
    title: 'Politics',
    hours: '25h',
    axiom: 'Understand power, freedom, and institutions',
    focus: 'Sandel, Harvard Justice, Yale PLSC 114',
    description: 'Utilitarianism, Kantian duty, Rawlsian fairness, Aristotelian telos, state sovereignty, and civic virtue.',
  },
  {
    track: 'Track 8',
    title: 'Linguistics',
    hours: '25h',
    axiom: 'Understand the invisible rules of language',
    focus: 'Pinker, Crash Course Linguistics, WALS',
    description: 'Universal grammar, phonetics, syntax constituency trees, language acquisition, and typological distributions.',
  },
]

const FOUNDATIONAL_MODULE_FILTERS = [
  { id: 0, label: 'All (63)', shortName: 'All' },
  { id: 1, label: 'T1 Philosophy (8)', shortName: 'Philosophy' },
  { id: 2, label: 'T2 Economics (8)', shortName: 'Economics' },
  { id: 3, label: 'T3 Art History (8)', shortName: 'Art History' },
  { id: 4, label: 'T4 Physics (8)', shortName: 'Physics' },
  { id: 5, label: 'T5 History (9)', shortName: 'History' },
  { id: 6, label: 'T6 Mathematics (8)', shortName: 'Mathematics' },
  { id: 7, label: 'T7 Politics (7)', shortName: 'Politics' },
  { id: 8, label: 'T8 Linguistics (7)', shortName: 'Linguistics' },
]

const APPLIED_TRACKS = [
  {
    track: 'Track A',
    title: 'EE & Digital Logic',
    hours: '24h',
    axiom: 'Demystifying computer architecture and semiconductor physics from bare components',
    focus: 'Ben Eater 8-bit CPU, The Engineering Mindset, Derive Notes',
    description: 'Build clock, registers, 8-bit ALU, 16-byte RAM, microcode EEPROM, and breadboard machine code CPU.',
  },
  {
    track: 'Track B',
    title: 'Cybersecurity & Defense',
    hours: '18h',
    axiom: 'Practical defensive and offensive security skills through real terminal environments',
    focus: 'freeCodeCamp Kali Linux, Hacker Joe Wireshark, Attack Chaining Lab, roadmap.sh',
    description: 'Kali Linux operations, Nmap port discovery, Wireshark packet capture, protocol analysis, and Dirb fuzzing.',
  },
  {
    track: 'Track C',
    title: 'Rhetoric & Narrative Craft',
    hours: '18h',
    axiom: 'Elevating argumentation for SOPs, grant pitches, and creative fiction',
    focus: 'Harvard Rhetoric PLL, Open University Creative Writing & Fiction Modules',
    description: 'Aristotelian appeals (ethos, pathos, logos), Ciceronian arrangement, fiction voice, and personal essay framing.',
  },
  {
    track: 'Track D',
    title: 'Industrial Design Sketching',
    hours: '8h',
    axiom: 'Rapid concept generation, perspective control, and linework confidence for design portfolios',
    focus: 'Jackie Create 7-day daily ideation drills, perspective grids, volumetric carving',
    description: 'Line confidence, 1/2-point perspective grids, volumetric carving, ellipses, lineweight hierarchy, and hero concept page.',
  },
]

const APPLIED_MODULE_FILTERS = [
  { id: 0, label: 'All (28)', shortName: 'All' },
  { id: 1, label: 'Track A: EE & Digital Logic (8)', shortName: 'EE & Logic' },
  { id: 2, label: 'Track B: Cybersecurity (7)', shortName: 'Cybersecurity' },
  { id: 3, label: 'Track C: Rhetoric & Writing (6)', shortName: 'Rhetoric' },
  { id: 4, label: 'Track D: Design Sketching (7)', shortName: 'ID Sketching' },
]

const filterTopicByModule = (topic, moduleId, isFoundational = false, isApplied = false) => {
  if (moduleId === 0) return true
  if (topic.module === moduleId) return true
  const titleLower = topic.title?.toLowerCase() || ''
  if (isFoundational) {
    if (
      titleLower.includes(`track ${moduleId}:`) ||
      titleLower.includes(`track ${moduleId} -`) ||
      titleLower.includes(`track ${moduleId} `)
    ) {
      return true
    }
    return false
  }
  if (isApplied) {
    const letters = ['a', 'b', 'c', 'd']
    const letter = letters[moduleId - 1]
    if (letter && (
      titleLower.includes(`track ${letter}:`) ||
      titleLower.includes(`track ${letter} -`) ||
      titleLower.includes(`track ${letter} `)
    )) {
      return true
    }
    return false
  }
  const prefix = `module ${moduleId}:`
  if (titleLower.includes(prefix)) return true
  return false
}

const CurriculumView = ({ curriculum, accentColor, onBack }) => {
  const { user } = useAuth()
  const [topics, setTopics] = useState([])
  const [resources, setResources] = useState([])
  const [addingTopic, setAddingTopic] = useState(false)
  const [addingResource, setAddingResource] = useState(false)
  const [editingResource, setEditingResource] = useState(null)
  const [newTopic, setNewTopic] = useState({ title: '', estimated_hours: '' })
  const [newResource, setNewResource] = useState({ title: '', author: '', resource_type: 'book', url: '' })
  const [pomodoroMap, setPomodoroMap] = useState({})
  const [resourcesOpen, setResourcesOpen] = useState(false)
  const [isScheduleOpen, setIsScheduleOpen] = useState(false)
  const [completedMocks, setCompletedMocks] = useState(() => {
    try {
      return JSON.parse(localStorage.getItem('polaris_ielts_completed_mocks') || '{}')
    } catch {
      return {}
    }
  })

  const toggleMockComplete = (mockId) => {
    setCompletedMocks(prev => {
      const next = { ...prev, [mockId]: !prev[mockId] }
      localStorage.setItem('polaris_ielts_completed_mocks', JSON.stringify(next))
      return next
    })
  }

  const downloadIeltsICS = () => {
    let icsLines = [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//Polaris Ecosystem//IELTS 2026 Schedule//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'X-WR-CALNAME:IELTS 2026 Sprint (Oct 3 Exam)',
      'X-WR-TIMEZONE:Asia/Kolkata'
    ]

    IELTS_SCHEDULE.forEach((s, idx) => {
      let startHour = 10;
      let startMin = 30;
      if (s.slot?.includes('Deep Work')) { startHour = 8; startMin = 0; }
      else if (s.slot?.includes('Weekend')) { startHour = 10; startMin = 0; }
      else if (s.slot?.includes('OFFICIAL EXAM')) { startHour = 9; startMin = 0; }
      else if (s.slot?.includes('Downtime')) { startHour = 17; startMin = 0; }

      const durationMins = parseInt(s.duration.replace('m', '')) || 30;
      let endHour = startHour + Math.floor((startMin + durationMins) / 60);
      let endMin = (startMin + durationMins) % 60;

      const d = s.date.replace(/-/g, '');
      const dtStart = `${d}T${startHour.toString().padStart(2, '0')}${startMin.toString().padStart(2, '0')}00`;
      const dtEnd = `${d}T${endHour.toString().padStart(2, '0')}${endMin.toString().padStart(2, '0')}00`;
      const uid = `ielts-2026-sprint-session-${idx + 1}@polaris.app`;

      icsLines.push('BEGIN:VEVENT')
      icsLines.push(`UID:${uid}`)
      icsLines.push(`DTSTAMP:20260829T130000Z`)
      icsLines.push(`DTSTART;TZID=Asia/Kolkata:${dtStart}`)
      icsLines.push(`DTEND;TZID=Asia/Kolkata:${dtEnd}`)
      icsLines.push(`SUMMARY:IELTS 2026: ${s.title}`)
      icsLines.push(`DESCRIPTION:${s.focus.replace(/\n/g, '\\n')}\\nResource: ${s.url || 'Cambridge Books'}`)
      if (s.url) icsLines.push(`URL:${s.url}`)
      icsLines.push('BEGIN:VALARM')
      icsLines.push('TRIGGER:-PT15M')
      icsLines.push('ACTION:DISPLAY')
      icsLines.push(`DESCRIPTION:Reminder: IELTS 2026: ${s.title} in 15 minutes`)
      icsLines.push('END:VALARM')
      icsLines.push('END:VEVENT')
    })

    icsLines.push('END:VCALENDAR')
    const rawIcs = icsLines.join('\r\n')
    const blob = new Blob([rawIcs], { type: 'text/calendar;charset=utf-8' })
    const url = URL.createObjectURL(blob)
    const link = document.createElement('a')
    link.href = url
    link.download = 'ielts_2026_study_schedule.ics'
    document.body.appendChild(link)
    link.click()
    document.body.removeChild(link)
    URL.revokeObjectURL(url)
  }

  const isIeltsCurriculum = Boolean(curriculum?.title?.toLowerCase()?.includes('ielts'))
  const isEmbeddedCurriculum = Boolean(curriculum?.title?.toLowerCase()?.includes('embedded'))
  const isFoundationalCurriculum = Boolean(curriculum?.title?.toLowerCase()?.includes('foundational'))
  const isAppliedCurriculum = Boolean(curriculum?.title?.toLowerCase()?.includes('applied'))
  const [selectedModule, setSelectedModule] = useState(0)

  useEffect(() => {
    setSelectedModule(0)
  }, [curriculum.id])

  useEffect(() => { fetchData() }, [curriculum.id])

  const fetchData = async () => {
    if (!user?.id) return
    const [topicRes, resourceRes] = await Promise.all([
      offlineSelect('curriculum_topics', { curriculum_id: curriculum.id, user_id: user.id }),
      offlineSelect('curriculum_resources', { curriculum_id: curriculum.id, user_id: user.id }),
    ])
    const sortedTopics = [...(topicRes.data || [])].sort((a, b) => (a.position || 0) - (b.position || 0))
    const sortedResources = [...(resourceRes.data || [])].sort((a, b) => new Date(a.created_at || 0) - new Date(b.created_at || 0))
    setTopics(sortedTopics)
    setResources(sortedResources)

    const titles = sortedTopics.map(t => t.title)
    if (titles.length && user?.id) {
      const { data: pomo } = await offlineSelect('pomodoro_logs', { user_id: user.id })
      if (pomo) {
        const map = {}
        pomo.forEach(p => {
          const match = titles.find(t => p.label?.toLowerCase().includes(t.toLowerCase().slice(0, 20)))
          if (match) map[match] = (map[match] || 0) + (p.duration_minutes || 0)
        })
        setPomodoroMap(map)
      }
    }
  }

  const doneCount = topics.filter(t => t.status === 'done').length
  const totalCount = topics.length
  const pct = totalCount > 0 ? Math.round((doneCount / totalCount) * 100) : 0
  const totalHours = topics.reduce((s, t) => s + (t.estimated_hours || 0), 0)
  const displayedTopics = (isEmbeddedCurriculum || isFoundationalCurriculum || isAppliedCurriculum) && selectedModule > 0
    ? topics.filter(t => filterTopicByModule(t, selectedModule, isFoundationalCurriculum, isAppliedCurriculum))
    : topics

  const R = 40, C = 2 * Math.PI * R
  const offset = C - (pct / 100) * C

  const addTopicHandler = async () => {
    if (!newTopic.title.trim() || !user?.id) return
    await offlineInsert('curriculum_topics', {
        user_id: user.id, curriculum_id: curriculum.id,
        title: newTopic.title, estimated_hours: parseFloat(newTopic.estimated_hours) || null,
        position: topics.length,
    })
    setNewTopic({ title: '', estimated_hours: '' })
    setAddingTopic(false)
    fetchData()
  }

  const addResourceHandler = async () => {
    if (!newResource.title.trim() || !user?.id) return
    await offlineInsert('curriculum_resources', {
        user_id: user.id, curriculum_id: curriculum.id, ...newResource,
    })
    setNewResource({ title: '', author: '', resource_type: 'book', url: '' })
    setAddingResource(false)
    fetchData()
  }

  const saveEditResource = async () => {
    if (!editingResource?.title?.trim() || !user?.id) return
    await offlineUpdate('curriculum_resources', { id: editingResource.id, user_id: user.id }, {
        title: editingResource.title,
        author: editingResource.author,
        url: editingResource.url,
        resource_type: editingResource.resource_type
    })
    setEditingResource(null)
    fetchData()
  }

  const deleteTopic = async (id) => {
    if (!user?.id) return
    await offlineDelete('curriculum_topics', { id, user_id: user.id })
    fetchData()
  }

  const deleteResource = async (id) => {
    if (!user?.id) return
    await offlineDelete('curriculum_resources', { id, user_id: user.id })
    fetchData()
  }

  return (
    <div className="max-w-2xl mx-auto space-y-6">
      {/* Back button */}
      <button
        onClick={onBack}
        className="flex items-center gap-2 text-nova/60 hover:text-starlight transition-colors text-sm font-body"
      >
        <ArrowLeft className="w-4 h-4" /> Back to shelf
      </button>

      {/* Header with donut */}
      <div className="flex items-start gap-6">
        <div className="flex-shrink-0 relative">
          <svg width="100" height="100" className="-rotate-90">
            <circle cx="50" cy="50" r={R} fill="none" stroke="rgba(59,130,246,0.1)" strokeWidth="6" />
            <circle
              cx="50" cy="50" r={R} fill="none" stroke={accentColor}
              strokeWidth="6" strokeLinecap="round"
              strokeDasharray={C} strokeDashoffset={offset}
              className="donut-ring"
            />
          </svg>
          <div className="absolute inset-0 flex items-center justify-center flex-col">
            <span className="text-lg font-mono text-starlight font-medium">{pct}%</span>
            <span className="text-[9px] font-mono text-nova/60">{doneCount}/{totalCount}</span>
          </div>
        </div>

        <div className="flex-1 min-w-0 pt-2">
          <div className="flex items-center justify-between">
            <h1 className="font-display text-xl font-bold text-starlight leading-tight">{curriculum.title}</h1>
            {isIeltsCurriculum && (
              <button 
                onClick={downloadIeltsICS}
                className="glass border border-emerald-500/30 text-emerald-400 hover:bg-emerald-500/20 px-3 py-1.5 rounded-lg text-xs font-mono uppercase tracking-wider flex items-center gap-1.5 transition-all"
                title="Download .ICS file to import into Google Calendar">
                <Download className="w-3.5 h-3.5" /> Download .ICS Sub-Calendar
              </button>
            )}
          </div>
          {curriculum.description && (
            <p className="font-body text-sm text-nova/60 mt-1">{curriculum.description}</p>
          )}
          <div className="flex gap-4 mt-2">
            {curriculum.estimated_hours && (
              <span className="text-xs font-mono text-nova/60">
                {curriculum.estimated_hours}h total • {totalHours}h mapped
              </span>
            )}
          </div>
        </div>
      </div>

      {/* If IELTS Curriculum, render IELTS 2026 Sprint Dashboard */}
      {isIeltsCurriculum && (
        <div className="space-y-6 pt-2">
          
          {/* Sub-Calendar Protection Note */}
          <div className="glass border border-sky/30 bg-sky/5 p-4 rounded-xl flex items-start gap-3">
            <ShieldCheck className="w-5 h-5 text-sky shrink-0 mt-0.5" />
            <div className="flex-1 text-xs text-starlight space-y-1">
              <p className="font-display text-sky text-sm">IELTS 2026 Preparation Sprint - Sub-Calendar & GCal Links</p>
              <p className="text-nova/60 leading-relaxed">
                Import <code className="text-sky bg-void/70 px-1 py-0.5 rounded">ielts_2026_study_schedule.ics</code> into your dedicated <b>IELTS sub-calendar</b> in Google Calendar to keep your main calendar clean. You can also click the 1-click <b>+ Add to GCal</b> links on individual sessions below.
              </p>
            </div>
          </div>

          <PracticeScoreTracker curriculumId={curriculum.id} />

          {/* 1. Verified 2026 Free Resources */}
          <div className="space-y-3">
            <h3 className="text-lg font-mono text-nova/60 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-amber-400" /> Current Verified 2026 Resources (No Random YouTube Mocks)
            </h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {IELTS_RESOURCES.map((res, i) => (
                <div key={i} className="glass border border-pulsar/40 p-3.5 rounded-xl flex flex-col justify-between space-y-2">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-mono px-2 py-0.5 rounded bg-sky/10 border border-sky/30 text-sky ">
                        {res.badge}
                      </span>
                      <CheckCircle className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
                    </div>
                    <h4 className="text-lg font-mono uppercase tracking-wider text-starlight leading-snug">{res.name}</h4>
                    <p className="text-[11px] text-nova/60 leading-relaxed">{res.desc}</p>
                  </div>
                  {res.url ? (
                    <a 
                      href={res.url} 
                      target="_blank" 
                      rel="noreferrer" 
                      className="mt-2 inline-flex items-center justify-center gap-1.5 text-[11px] text-sky hover:text-starlight bg-sky/10 border border-sky/20 py-1.5 rounded-lg transition-colors">
                      Open Resource <ExternalLink className="w-3 h-3" />
                    </a>
                  ) : (
                    <span className="mt-2 text-center text-[11px] text-nova/60 bg-void/60 border border-blue-900/10 py-1 rounded-lg">
                      Local Cambridge PDFs
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* 2. Graded Online Mock Test Collections (IELTS Online Tests) with Tick Options */}
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-lg font-mono text-starlight flex items-center gap-2">
                <CheckCircle className="w-4 h-4 text-emerald-400" /> Graded Mock Test Collections (IELTS Online Tests)
              </h3>
              <span className="text-[11px] font-mono text-emerald-400 bg-emerald-500/10 border border-emerald-500/20 px-2 py-0.5 rounded-full">
                {Object.values(completedMocks).filter(Boolean).length} / {GRADED_MOCK_TESTS.length} Completed
              </span>
            </div>
            <p className="text-[11px] text-nova/60 leading-relaxed">
              Official sample tests are un-graded. These collections are <b>auto-graded</b> with instant band score feedback for Listening, Reading, Writing, and Speaking. Tick them off as you complete each mock set:
            </p>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {GRADED_MOCK_TESTS.map(mock => {
                const isDone = !!completedMocks[mock.id]

                return (
                  <div 
                    key={mock.id} 
                    className={`glass border p-3.5 rounded-xl flex flex-col justify-between space-y-3 transition-all ${
                      isDone 
                        ? 'border-emerald-500/40 bg-emerald-500/5' 
                        : 'border-pulsar/40 hover:border-sky/30'
                    }`}>
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-mono px-2 py-0.5 rounded bg-emerald-500/10 border border-emerald-500/30 text-emerald-400 font-semibold">
                          {mock.badge}
                        </span>

                        {/* Interactive Tick Checkbox */}
                        <button
                          onClick={() => toggleMockComplete(mock.id)}
                          className={`px-2.5 py-1 rounded-lg text-xs font-mono uppercase tracking-wider flex items-center gap-1.5 transition-all ${
                            isDone 
                              ? 'bg-emerald-500 text-void font-bold shadow-sm' 
                              : 'bg-stardust/40 text-nova/60 border border-pulsar/40 hover:text-starlight hover:border-sky/40'
                          }`}>
                          <CheckCircle className={`w-3.5 h-3.5 ${isDone ? 'text-void fill-current' : 'text-nova/60'}`} />
                          <span>{isDone ? 'Completed ✓' : 'Mark Completed'}</span>
                        </button>
                      </div>

                      <h4 className={`text-xs font-mono uppercase tracking-wider transition-colors ${isDone ? 'text-emerald-300 line-through' : 'text-starlight'}`}>
                        {mock.title}
                      </h4>
                      <p className="text-[11px] text-nova/60 leading-relaxed">{mock.desc}</p>
                    </div>

                    <div className="pt-2 flex items-center justify-between border-t border-blue-900/15">
                      <a 
                        href={mock.url} 
                        target="_blank" 
                        rel="noreferrer" 
                        className="inline-flex items-center gap-1.5 text-[11px] text-sky hover:text-starlight bg-sky/10 border border-sky/20 px-3 py-1.5 rounded-lg transition-colors font-mono">
                        Take Graded Mock <ExternalLink className="w-3 h-3" />
                      </a>

                      {isDone && (
                        <span className="text-xs font-mono text-emerald-400 flex items-center gap-1">
                          Graded & Saved
                        </span>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </div>

          {/* 3. 28-Day Writing De-Rusting & Computer Adaptation Schedule (Oct 3 Exam Target) */}
          <div className="space-y-4">
            <button onClick={() => setIsScheduleOpen(!isScheduleOpen)} className="w-full flex items-center justify-between hover:opacity-80 transition-opacity text-left">
              <h3 className="text-lg font-mono text-nova/60 flex items-center gap-2">
                <BookOpen className="w-4 h-4 text-sky" /> 28-Day De-Rusting & Computer Adaptation Schedule
              </h3>
              {isScheduleOpen ? <ChevronDown className="w-5 h-5 text-nova/60 rotate-180" /> : <ChevronDown className="w-5 h-5 text-nova/60" />}
            </button>

            {isScheduleOpen && (
              <div className="space-y-4 pt-2">

            {[1, 2, 3, 4, 5].map(weekNum => {
              const weekSessions = IELTS_SCHEDULE.filter(s => s.week === weekNum)
              const weekLabel = 
                weekNum === 1 ? 'Week 1 - Diagnostic & Habit Lock-in (Aug 31 - Sep 6)' :
                weekNum === 2 ? 'Week 2 - Targeted Writing Reps & Computer Adaptation (Sep 7 - Sep 13)' :
                weekNum === 3 ? 'Week 3 - Advanced Writing Reps & Complex Sentences (Sep 14 - Sep 20)' :
                weekNum === 4 ? 'Week 4 - Full Simulation Mocks & Mistake Audit (Sep 21 - Sep 27)' :
                'Final Polish & Official Exam Day (Sep 28 - Oct 3)'

              return (
                <div key={weekNum} className="glass border border-blue-900/25 rounded-xl p-4 space-y-3">
                  <div className="flex items-center justify-between border-b border-pulsar/30 pb-2">
                    <h4 className="font-display text-starlight text-lg flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-sky" /> {weekLabel}
                    </h4>
                    <span className="text-xs font-mono text-sky bg-sky/10 border border-sky/20 px-2 py-0.5 rounded-full">
                      {weekSessions.length} Sessions
                    </span>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {weekSessions.map((s, idx) => (
                      <div key={idx} className="bg-void/40 border border-pulsar/30 rounded-lg p-3 flex flex-col justify-between space-y-2">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[11px] font-mono font-bold text-sky">{s.day} ({s.date.slice(5)})</span>
                            <span className={`text-[9px] font-mono px-1.5 py-0.5 rounded border ${
                              s.slot?.includes('Weekend') 
                                ? 'bg-amber-500/10 text-amber-400 border-amber-500/30' 
                                : s.slot?.includes('Deep Work')
                                ? 'bg-purple-500/10 text-purple-300 border-purple-500/30'
                                : 'bg-sky/10 text-sky border-sky/30'
                            }`}>
                              {s.slot || 'Deep Study'}
                            </span>
                          </div>
                          <p className="text-sm font-display font-bold text-starlight leading-snug">{s.title}</p>
                          <p className="text-xs text-nova/60 leading-snug">{s.focus}</p>
                        </div>

                        <div className="pt-1.5 flex items-center justify-between border-t border-pulsar/20 text-xs">
                          <span className="text-[10px] font-mono text-nova/60">{s.duration}</span>
                          <div className="flex items-center gap-2">
                            {s.url && (
                              <a 
                                href={s.url} 
                                target="_blank" 
                                rel="noreferrer" 
                                className="text-sky hover:underline flex items-center gap-1">
                                Resource <ExternalLink className="w-2.5 h-2.5" />
                              </a>
                            )}
                            <a 
                              href={makeGCalUrl(s)} 
                              target="_blank" 
                              rel="noreferrer" 
                              className="text-amber-400 hover:underline flex items-center gap-1 font-mono">
                              + Add to GCal <Calendar className="w-2.5 h-2.5" />
                            </a>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )
            })}
            </div>
            )} {/* end isScheduleOpen */}
          </div>
        </div>
      )}

      

      {/* If Embedded Systems Curriculum, render Embedded Systems Architecture dashboard */}
      {isEmbeddedCurriculum && (
        <div className="space-y-6 pt-2">
          {/* Architecture Container */}
          <div className="glass border border-amber-500/30 bg-amber-500/5 p-4 rounded-xl space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-amber-500/20 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-400">
                  <Cpu className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-starlight text-base font-bold flex items-center gap-2">
                    Embedded Systems & Firmware Architecture
                  </h3>
                  <p className="text-xs text-nova/60 mt-0.5">
                    98-hour progressive roadmap across 4 foundational engineering pillars and 8 modules.
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-amber-500/10 border border-amber-500/30 text-amber-400 whitespace-nowrap">
                98h - 8 Modules - 56 Tasks
              </span>
            </div>

            {/* 4 Competency Pillars Grid */}
            <div className="space-y-2">
              <span className="text-xs font-mono uppercase tracking-wider text-amber-400 font-medium flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" /> 4 Competency Pillars
              </span>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {EMBEDDED_PILLARS.map((pillar, idx) => (
                  <div
                    key={idx}
                    className="bg-void/60 border border-amber-500/20 rounded-xl p-3.5 flex flex-col justify-between space-y-2 hover:border-amber-500/40 transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/30">
                          {pillar.pillar}
                        </span>
                        <span className="text-[11px] font-mono text-nova/50">{pillar.hours}</span>
                      </div>
                      <h4 className="text-sm font-display font-bold text-starlight leading-snug">
                        {pillar.title}
                      </h4>
                      <p className="text-xs text-amber-300 font-mono text-[11px] leading-tight">
                        {pillar.focus}
                      </p>
                    </div>
                    <p className="text-[11px] text-nova/60 leading-relaxed border-t border-pulsar/20 pt-2">
                      {pillar.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* 4 Source Repositories */}
            <div className="space-y-2 pt-1">
              <span className="text-xs font-mono uppercase tracking-wider text-amber-400 font-medium flex items-center gap-1.5">
                <Code className="w-3.5 h-3.5" /> Curated Open-Source Repositories
              </span>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {EMBEDDED_SOURCE_REPOS.map((repo, idx) => (
                  <div
                    key={idx}
                    className="bg-void/60 border border-pulsar/40 hover:border-amber-500/30 rounded-xl p-3.5 flex flex-col justify-between space-y-2.5 transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-void/80 border border-pulsar/30 text-nova/70">
                          {repo.author}
                        </span>
                        <span className="text-[10px] font-mono px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-400 border border-amber-500/20">
                          {repo.badge}
                        </span>
                      </div>
                      <h4 className="text-sm font-display font-bold text-starlight leading-tight">
                        {repo.title}
                      </h4>
                      <p className="text-[11px] text-nova/60 leading-relaxed">
                        {repo.description}
                      </p>
                    </div>
                    <div className="pt-2 border-t border-pulsar/20 flex items-center justify-between gap-2">
                      <a
                        href={repo.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 text-xs font-mono text-amber-400 hover:text-amber-300 hover:underline transition-colors"
                      >
                        View Repository <ExternalLink className="w-3 h-3" />
                      </a>
                      {repo.liveSite && (
                        <a
                          href={repo.liveSite}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] font-mono text-nova/60 hover:text-starlight hover:underline transition-colors"
                        >
                          <Globe className="w-3 h-3" /> Live Notes
                        </a>
                      )}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Module Filter Bar */}
            <div className="space-y-2 pt-2 border-t border-amber-500/20">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-wider text-amber-400 font-medium flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5" /> Module Filter
                </span>
                {selectedModule > 0 && (
                  <button
                    onClick={() => setSelectedModule(0)}
                    className="text-[11px] font-mono text-nova/60 hover:text-amber-400 transition-colors"
                  >
                    Reset Filter
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {EMBEDDED_MODULE_FILTERS.map(m => {
                  const isActive = selectedModule === m.id
                  const labelText = m.id === 0 ? `All (${topics.length || 56})` : m.label

                  return (
                    <button
                      key={m.id}
                      onClick={() => setSelectedModule(m.id)}
                      className={`font-mono text-xs px-2.5 py-1 rounded-lg transition-colors ${
                        isActive
                          ? 'bg-amber-500/20 text-amber-300 border border-amber-500/50'
                          : 'bg-void/60 text-nova/60 border border-pulsar/30 hover:text-starlight hover:border-amber-500/30'
                      }`}
                    >
                      {labelText}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* If Foundational Disciplines Curriculum, render Foundational Disciplines Framework dashboard */}
      {isFoundationalCurriculum && (
        <div className="space-y-6 pt-2">
          <div className="glass border border-purple-500/30 bg-purple-500/5 p-4 rounded-xl space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-purple-500/20 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-purple-500/10 border border-purple-500/30 text-purple-400">
                  <Layers className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-starlight text-base font-bold flex items-center gap-2">
                    Foundational Disciplines: Intellectual Frameworks
                  </h3>
                  <p className="text-xs text-nova/60 mt-0.5">
                    200-hour structured curriculum across 8 foundational tracks and 63 trackable milestones.
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-purple-500/10 border border-purple-500/30 text-purple-400 whitespace-nowrap">
                200h - 8 Tracks - 63 Tasks
              </span>
            </div>

            {/* 8 Tracks Grid */}
            <div className="space-y-2">
              <span className="text-xs font-mono uppercase tracking-wider text-purple-400 font-medium flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" /> 8 Foundational Tracks
              </span>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {FOUNDATIONAL_TRACKS.map((track, idx) => (
                  <div
                    key={idx}
                    className="bg-void/60 border border-purple-500/20 rounded-xl p-3.5 flex flex-col justify-between space-y-2 hover:border-purple-500/40 transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-purple-500/10 text-purple-400 border border-purple-500/30">
                          {track.track}
                        </span>
                        <span className="text-[11px] font-mono text-nova/50">{track.hours}</span>
                      </div>
                      <h4 className="text-sm font-display font-bold text-starlight leading-snug">
                        {track.title}
                      </h4>
                      <p className="text-xs text-purple-300 font-mono text-[11px] leading-tight">
                        {track.axiom}
                      </p>
                    </div>
                    <p className="text-[11px] text-nova/60 leading-relaxed border-t border-pulsar/20 pt-2">
                      {track.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Track Filter Bar */}
            <div className="space-y-2 pt-2 border-t border-purple-500/20">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-wider text-purple-400 font-medium flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5" /> Track Filter
                </span>
                {selectedModule > 0 && (
                  <button
                    onClick={() => setSelectedModule(0)}
                    className="text-[11px] font-mono text-nova/60 hover:text-purple-400 transition-colors"
                  >
                    Reset Filter
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {FOUNDATIONAL_MODULE_FILTERS.map(m => {
                  const isActive = selectedModule === m.id
                  const labelText = m.id === 0 ? `All (${topics.length || 63})` : m.label

                  return (
                    <button
                      key={m.id}
                      onClick={() => setSelectedModule(m.id)}
                      className={`font-mono text-xs px-2.5 py-1 rounded-lg transition-colors ${
                        isActive
                          ? 'bg-purple-500/20 text-purple-300 border border-purple-500/50'
                          : 'bg-void/60 text-nova/60 border border-pulsar/30 hover:text-starlight hover:border-purple-500/30'
                      }`}
                    >
                      {labelText}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* If Applied Skills Curriculum, render Applied Skills Framework dashboard */}
      {isAppliedCurriculum && (
        <div className="space-y-6 pt-2">
          <div className="glass border border-blue-500/30 bg-blue-500/5 p-4 rounded-xl space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-blue-500/20 pb-3">
              <div className="flex items-center gap-2.5">
                <div className="p-2 rounded-lg bg-blue-500/10 border border-blue-500/30 text-blue-400">
                  <Cpu className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="font-display text-starlight text-base font-bold flex items-center gap-2">
                    Applied Skills: Engineering, Security, Design & Rhetoric
                  </h3>
                  <p className="text-xs text-nova/60 mt-0.5">
                    68-hour structured curriculum across 4 applied tracks and 28 trackable milestones.
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-blue-500/10 border border-blue-500/30 text-blue-400 whitespace-nowrap">
                68h - 4 Tracks - 28 Tasks
              </span>
            </div>

            {/* 4 Tracks Grid */}
            <div className="space-y-2">
              <span className="text-xs font-mono uppercase tracking-wider text-blue-400 font-medium flex items-center gap-1.5">
                <Layers className="w-3.5 h-3.5" /> 4 Applied Tracks
              </span>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-3">
                {APPLIED_TRACKS.map((track, idx) => (
                  <div
                    key={idx}
                    className="bg-void/60 border border-blue-500/20 rounded-xl p-3.5 flex flex-col justify-between space-y-2 hover:border-blue-500/40 transition-colors"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="text-[10px] font-mono font-bold uppercase tracking-wider px-2 py-0.5 rounded bg-blue-500/10 text-blue-400 border border-blue-500/30">
                          {track.track}
                        </span>
                        <span className="text-[11px] font-mono text-nova/50">{track.hours}</span>
                      </div>
                      <h4 className="text-sm font-display font-bold text-starlight leading-snug">
                        {track.title}
                      </h4>
                      <p className="text-xs text-blue-300 font-mono text-[11px] leading-tight">
                        {track.axiom}
                      </p>
                    </div>
                    <p className="text-[11px] text-nova/60 leading-relaxed border-t border-pulsar/20 pt-2">
                      {track.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* Track Filter Bar */}
            <div className="space-y-2 pt-2 border-t border-blue-500/20">
              <div className="flex items-center justify-between">
                <span className="text-xs font-mono uppercase tracking-wider text-blue-400 font-medium flex items-center gap-1.5">
                  <Filter className="w-3.5 h-3.5" /> Track Filter
                </span>
                {selectedModule > 0 && (
                  <button
                    onClick={() => setSelectedModule(0)}
                    className="text-[11px] font-mono text-nova/60 hover:text-blue-400 transition-colors"
                  >
                    Reset Filter
                  </button>
                )}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {APPLIED_MODULE_FILTERS.map(m => {
                  const isActive = selectedModule === m.id
                  const labelText = m.id === 0 ? `All (${topics.length || 28})` : m.label

                  return (
                    <button
                      key={m.id}
                      onClick={() => setSelectedModule(m.id)}
                      className={`font-mono text-xs px-2.5 py-1 rounded-lg transition-colors ${
                        isActive
                          ? 'bg-blue-500/20 text-blue-300 border border-blue-500/50'
                          : 'bg-void/60 text-nova/60 border border-pulsar/30 hover:text-starlight hover:border-blue-500/30'
                      }`}
                    >
                      {labelText}
                    </button>
                  )
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Syllabus */}
      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <h2 className="font-display text-xl font-bold text-starlight">Syllabus</h2>
            {(isEmbeddedCurriculum || isFoundationalCurriculum || isAppliedCurriculum) && selectedModule > 0 && (
              <span className={`text-xs font-mono px-2 py-0.5 rounded-full border ${
                isFoundationalCurriculum
                  ? 'text-purple-400 bg-purple-500/10 border-purple-500/30'
                  : isAppliedCurriculum
                  ? 'text-blue-400 bg-blue-500/10 border-blue-500/30'
                  : 'text-amber-400 bg-amber-500/10 border-amber-500/30'
              }`}>
                {displayedTopics.length} of {topics.length} shown
              </span>
            )}
          </div>
          <button onClick={() => setAddingTopic(true)}
            className="text-nova/60 hover:text-starlight text-xs font-body flex items-center gap-1 transition-colors">
            <Plus className="w-3 h-3" /> Add topic
          </button>
        </div>

        {addingTopic && (
          <div className="bg-stardust border border-cosmic rounded-xl p-3 space-y-2">
            <input type="text" placeholder="Topic title..." value={newTopic.title}
              onChange={e => setNewTopic(p => ({ ...p, title: e.target.value }))}
              onKeyDown={e => e.key === 'Enter' && addTopicHandler()}
              className="w-full bg-void border border-cosmic rounded px-3 py-2 text-sm text-starlight outline-none focus:border-pulsar font-body" autoFocus />
            <div className="flex gap-2 items-center">
              <input type="number" placeholder="Hours" value={newTopic.estimated_hours}
                onChange={e => setNewTopic(p => ({ ...p, estimated_hours: e.target.value }))}
                className="w-20 bg-void border border-cosmic rounded px-2 py-1 text-xs text-nova outline-none font-mono focus:border-pulsar" />
              <button onClick={addTopicHandler} className="px-3 py-1.5 text-xs font-mono uppercase tracking-wider rounded" style={{ background: accentColor, color: '#fff' }}>Add</button>
              <button onClick={() => setAddingTopic(false)} className="text-nova hover:text-starlight text-xs transition-colors">Cancel</button>
            </div>
          </div>
        )}

        {displayedTopics.map(topic => (
          <div key={topic.id} className="relative group/topic">
            <TopicCard
              topic={topic} accentColor={accentColor}
              pomodoroMins={pomodoroMap[topic.title] || 0}
              onUpdate={fetchData}
            />
            <button onClick={() => deleteTopic(topic.id)}
              className="absolute top-3 right-3 text-nova/60 hover:text-danger opacity-0 group-hover/topic:opacity-100 transition-all">
              <Trash2 className="w-3 h-3" />
            </button>
          </div>
        ))}

        {displayedTopics.length === 0 && !addingTopic && (
          <div className="text-center py-8 text-nova/60 font-body text-sm italic">
            {(isEmbeddedCurriculum || isFoundationalCurriculum || isAppliedCurriculum) && selectedModule > 0
              ? (isFoundationalCurriculum || isAppliedCurriculum ? 'No topics match the selected track filter.' : 'No topics match the selected module filter.')
              : 'No topics yet. Click "Add topic" to build your syllabus.'}
          </div>
        )}
      </div>

      {/* Resources - collapsible dropdown */}
      <div className="glass border border-blue-900/15 rounded-xl overflow-hidden">
        <button
          onClick={() => setResourcesOpen(!resourcesOpen)}
          className="w-full flex items-center justify-between px-4 py-3 hover:bg-white/[0.02] transition-colors"
        >
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4" style={{ color: accentColor }} />
            <span className="font-display text-sm text-starlight">Resources</span>
            <span className="text-xs font-mono text-nova/60 ml-1">({resources.length})</span>
          </div>
          <ChevronDown className={`w-4 h-4 text-nova/60 transition-transform duration-200 ${resourcesOpen ? 'rotate-180' : ''}`} />
        </button>

        {resourcesOpen && (
          <div className="px-4 pb-4 space-y-2 border-t border-blue-900/10 pt-3">
            <div className="flex justify-end">
              <button onClick={() => setAddingResource(true)}
                className="text-nova/60 hover:text-starlight text-xs font-body flex items-center gap-1 transition-colors">
                <Plus className="w-3 h-3" /> Add
              </button>
            </div>

            {addingResource && (
              <div className="bg-stardust border border-cosmic rounded-lg p-3 space-y-2">
                <input type="text" placeholder="Title..." value={newResource.title}
                  onChange={e => setNewResource(p => ({ ...p, title: e.target.value }))}
                  className="w-full bg-void border border-cosmic rounded px-2.5 py-1.5 text-xs text-starlight outline-none font-body focus:border-pulsar" autoFocus />
                <input type="text" placeholder="Author/Description..." value={newResource.author}
                  onChange={e => setNewResource(p => ({ ...p, author: e.target.value }))}
                  className="w-full bg-void border border-cosmic rounded px-2.5 py-1.5 text-xs text-nova outline-none font-body focus:border-pulsar" />
                <input type="text" placeholder="URL link (optional)..." value={newResource.url}
                  onChange={e => setNewResource(p => ({ ...p, url: e.target.value }))}
                  className="w-full bg-void border border-cosmic rounded px-2.5 py-1.5 text-xs text-nova outline-none font-body focus:border-pulsar font-mono" />
                <div className="flex gap-2 items-center">
                  <select value={newResource.resource_type}
                    onChange={e => setNewResource(p => ({ ...p, resource_type: e.target.value }))}
                    className="bg-void text-xs text-starlight border border-cosmic rounded px-2 py-1 outline-none font-body focus:border-pulsar">
                    <option value="book">Book</option>
                    <option value="article">Article</option>
                    <option value="video">Video</option>
                    <option value="course">Course</option>
                    <option value="podcast">Podcast</option>
                  </select>
                  <button onClick={addResourceHandler} className="px-3 py-1.5 text-xs font-mono uppercase tracking-wider rounded" style={{ background: accentColor, color: '#fff' }}>Add</button>
                  <button onClick={() => setAddingResource(false)} className="text-nova hover:text-starlight text-xs transition-colors">Cancel</button>
                </div>
              </div>
            )}

            {resources.map(r => (
              <div key={r.id} className="py-2 px-3 rounded-lg hover:bg-white/[0.02] transition-all group/res">
                {editingResource?.id === r.id ? (
                  <div className="bg-void border border-cosmic rounded-lg p-3 space-y-2">
                    <input type="text" placeholder="Title..." value={editingResource.title}
                      onChange={e => setEditingResource(p => ({ ...p, title: e.target.value }))}
                      className="w-full bg-void border border-cosmic rounded px-2.5 py-1.5 text-xs text-starlight outline-none font-body focus:border-pulsar" autoFocus />
                    <input type="text" placeholder="Author/Description..." value={editingResource.author || ''}
                      onChange={e => setEditingResource(p => ({ ...p, author: e.target.value }))}
                      className="w-full bg-void border border-cosmic rounded px-2.5 py-1.5 text-xs text-nova outline-none font-body focus:border-pulsar" />
                    <input type="text" placeholder="URL link (optional)..." value={editingResource.url || ''}
                      onChange={e => setEditingResource(p => ({ ...p, url: e.target.value }))}
                      className="w-full bg-void border border-cosmic rounded px-2.5 py-1.5 text-xs text-nova outline-none font-body focus:border-pulsar font-mono" />
                    <div className="flex gap-2 items-center">
                      <select value={editingResource.resource_type}
                        onChange={e => setEditingResource(p => ({ ...p, resource_type: e.target.value }))}
                        className="bg-stardust text-xs text-starlight border border-cosmic rounded px-2 py-1 outline-none font-body focus:border-pulsar">
                        <option value="book">Book</option>
                        <option value="article">Article</option>
                        <option value="video">Video</option>
                        <option value="course">Course</option>
                        <option value="podcast">Podcast</option>
                      </select>
                      <button onClick={saveEditResource} className="px-3 py-1.5 text-xs font-mono uppercase tracking-wider rounded" style={{ background: accentColor, color: '#fff' }}>Save</button>
                      <button onClick={() => setEditingResource(null)} className="text-nova hover:text-starlight text-xs transition-colors">Cancel</button>
                    </div>
                  </div>
                ) : (
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3 min-w-0" onClick={() => setEditingResource(r)} style={{ cursor: 'pointer' }}>
                      <span className="text-[9px] font-mono px-1.5 py-0.5 rounded flex-shrink-0" style={{ background: `${accentColor}15`, color: `${accentColor}90` }}>
                        {r.resource_type}
                      </span>
                      <div className="min-w-0">
                        <span className="font-body text-xs text-starlight truncate block group-hover/res:text-white transition-colors">{r.title}</span>
                        {r.author && <span className="text-xs font-body text-nova/60">{r.author}</span>}
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      {safeExternalUrl(r.url) && (
                        <a href={safeExternalUrl(r.url)} target="_blank" rel="noopener noreferrer"
                          className="text-xs font-mono flex items-center gap-1 hover:underline" style={{ color: accentColor }}>
                          <LinkIcon className="w-3 h-3" />
                        </a>
                      )}
                      <button onClick={() => deleteResource(r.id)}
                        className="text-nova/40 hover:text-danger opacity-50 group-hover/res:opacity-100 transition-all">
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                )}
              </div>
            ))}

            {resources.length === 0 && !addingResource && (
              <p className="text-xs text-nova/60/50 font-body italic text-center py-2">No resources yet.</p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default CurriculumView


