// ─────────────────────────────────────────────────────────────────────────────
// POLARIS - Complete Default Data
// Timeless engineering, research, and portfolio starter defaults
// ─────────────────────────────────────────────────────────────────────────────

const futureIsoDate = (daysAhead = 0) => {
  const d = new Date();
  d.setDate(d.getDate() + daysAhead);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
};

// ── Identity ──────────────────────────────────────────────────────────────────

export const DEFAULT_CLARITY_ANCHOR =
  "Engineer who thinks like a designer. Inventor, not just engineer. Build things that matter for people who need them.";

export const DEFAULT_CURRENT_CHAPTER = "Chapter I: The Foundation";

export const DEFAULT_EULOGY = {
  version_label: "Original Blueprint",
  written_date: futureIsoDate(0),
  content:
    "A dedicated engineer and designer devoted to making impactful technology, sustainable products, and creative systems that empower communities. Devoted to lifelong learning and building things that matter, combining technical rigor with human-centered design, and achieving independence through creative invention.",
};

// ── Constellation Nodes ───────────────────────────────────────────────────────

export const DEFAULT_NODES = [
  { type: "root",     title: "POLARIS",   description: "North star - Graduate studies -> Independence through invention", x_pos: 0.5,  y_pos: 0.5  },
  { type: "career",   title: "Career",    description: "Portfolio, research, applications, internships",         x_pos: 0.25, y_pos: 0.25 },
  { type: "academic", title: "Academic",  description: "Coursework, GPA maintenance, lab exams",                 x_pos: 0.75, y_pos: 0.25 },
  { type: "self",     title: "Self",      description: "Fitness, creative work, financial health, wellbeing",    x_pos: 0.5,  y_pos: 0.8  },
];

export const DEFAULT_SUBNODES = [
  { type: "career",   title: "Portfolio",             description: "Engineering projects documented with design process",       x_pos: 0.08, y_pos: 0.1,  parentTitle: "Career"    },
  { type: "career",   title: "Graduate Applications", description: "Target graduate programs, statements, and scholarships",   x_pos: 0.18, y_pos: 0.05, parentTitle: "Career"    },
  { type: "career",   title: "Hardware Prototyping",  description: "Custom schematics, PCB layout, and board validation",       x_pos: 0.28, y_pos: 0.1,  parentTitle: "Career"    },
  { type: "career",   title: "Research Paper",        description: "Literature review, experiments, and journal manuscript",    x_pos: 0.18, y_pos: 0.2,  parentTitle: "Career"    },
  { type: "career",   title: "Systems Engineering",   description: "Embedded firmware, control loops, and automation builds",   x_pos: 0.08, y_pos: 0.25, parentTitle: "Career"    },
  { type: "career",   title: "Product Design",        description: "Human-centered hardware concepts and physical prototypes",  x_pos: 0.28, y_pos: 0.25, parentTitle: "Career"    },
  { type: "academic", title: "Coursework",            description: "Core engineering modules, labs, and assessments",           x_pos: 0.72, y_pos: 0.1,  parentTitle: "Academic"  },
  { type: "academic", title: "Lab Research",          description: "Experimental validation, simulation, and advisor syncs",    x_pos: 0.82, y_pos: 0.15, parentTitle: "Academic"  },
  { type: "self",     title: "Fitness",               description: "Consistent athletic training and movement habit",           x_pos: 0.38, y_pos: 0.85, parentTitle: "Self"      },
  { type: "self",     title: "Creative",              description: "Technical writing, sketching, music, and storytelling",     x_pos: 0.5,  y_pos: 0.92, parentTitle: "Self"      },
  { type: "self",     title: "Financial",             description: "Budgeting, savings rate, and long-term independence",       x_pos: 0.62, y_pos: 0.85, parentTitle: "Self"      },
];

// ── Goals ─────────────────────────────────────────────────────────────────────

export const DEFAULT_GOALS = [

  // ── DAILY ────────────────────────────────────────────────────────────────────
  { node_title: "Research Paper",        scope: "daily", title: "Read and annotate 1 peer-reviewed paper",           target: 1,  unit: "paper",    xp_reward: 20 },
  { node_title: "Portfolio",             scope: "daily", title: "Add content to an engineering portfolio case study", target: 1,  unit: "session",  xp_reward: 20 },
  { node_title: "Fitness",               scope: "daily", title: "Complete strength session or 30 min movement",       target: 1,  unit: "session",  xp_reward: 15 },
  { node_title: "Creative",              scope: "daily", title: "10 minutes of non-technical creative work",          target: 10, unit: "minutes",  xp_reward: 10 },

  // ── WEEKLY ───────────────────────────────────────────────────────────────────
  { node_title: "Research Paper",        scope: "weekly", title: "Read and annotate papers for literature base",              target: 5,   unit: "papers",   xp_reward: 50 },
  { node_title: "Research Paper",        scope: "weekly", title: "Write 500 words of manuscript draft",                      target: 500, unit: "words",    xp_reward: 50 },
  { node_title: "Hardware Prototyping",  scope: "weekly", title: "Advance schematic or PCB layout in KiCad",                 target: 1,   unit: "session",  xp_reward: 50 },
  { node_title: "Systems Engineering",   scope: "weekly", title: "Work on embedded firmware or control simulation",            target: 2,   unit: "sessions", xp_reward: 50 },
  { node_title: "Portfolio",             scope: "weekly", title: "Work on portfolio site or project documentation",            target: 2,   unit: "sessions", xp_reward: 50 },
  { node_title: "Graduate Applications", scope: "weekly", title: "Research one graduate program or scholarship on tracker",    target: 1,   unit: "entry",    xp_reward: 50 },
  { node_title: "Graduate Applications", scope: "weekly", title: "Draft or refine Statement of Purpose section",               target: 2,   unit: "sessions", xp_reward: 50 },
  { node_title: "Fitness",               scope: "weekly", title: "Complete 4 resistance or strength sessions",                 target: 4,   unit: "sessions", xp_reward: 50 },
  { node_title: "Creative",              scope: "weekly", title: "Write one essay draft or creative study",                  target: 1,   unit: "draft",    xp_reward: 50 },
  { node_title: "Coursework",            scope: "weekly", title: "Stay on top of assigned coursework with zero backlogs",      target: 1,   unit: "review",   xp_reward: 50 },
  { node_title: "Lab Research",          scope: "weekly", title: "Meet with or update research advisor on lab progress",       target: 1,   unit: "update",   xp_reward: 50 },

  // ── MONTHLY ──────────────────────────────────────────────────────────────────
  { node_title: "Research Paper",        scope: "monthly", title: "Complete one full section of the research manuscript",     target: 1,  unit: "section",    xp_reward: 50 },
  { node_title: "Research Paper",        scope: "monthly", title: "Collect and categorize 20+ papers in reference manager",   target: 20, unit: "papers",     xp_reward: 50 },
  { node_title: "Hardware Prototyping",  scope: "monthly", title: "Complete one hardware milestone (schematic/BOM/PCB)",        target: 1,  unit: "milestone",  xp_reward: 50 },
  { node_title: "Systems Engineering",   scope: "monthly", title: "Complete one simulation or firmware subsystem phase",      target: 1,  unit: "phase",      xp_reward: 50 },
  { node_title: "Portfolio",             scope: "monthly", title: "Publish one complete project case study to portfolio site",target: 1,  unit: "case study", xp_reward: 50 },
  { node_title: "Graduate Applications", scope: "monthly", title: "Verify 5 program deadlines and application requirements",  target: 5,  unit: "programs",   xp_reward: 50 },
  { node_title: "Fitness",               scope: "monthly", title: "Track progressive overload across core lifts and movement",  target: 1,  unit: "milestone",  xp_reward: 50 },
  { node_title: "Creative",              scope: "monthly", title: "Publish one long-form technical or creative piece",        target: 1,  unit: "post",       xp_reward: 50 },
  { node_title: "Financial",             scope: "monthly", title: "Review monthly spending, savings rate, and grant options", target: 1,  unit: "review",     xp_reward: 50 },
  { node_title: "Coursework",            scope: "monthly", title: "Complete all lab assignments and submissions on time",     target: 1,  unit: "month",      xp_reward: 50 },

  // ── QUARTERLY ────────────────────────────────────────────────────────────────
  { node_title: "Research Paper",        scope: "quarterly", title: "Complete full draft of research manuscript",             target: 1,  unit: "draft",      xp_reward: 50 },
  { node_title: "Hardware Prototyping",  scope: "quarterly", title: "Fabricate and bench-validate revision 1 PCB",            target: 1,  unit: "milestone",  xp_reward: 50 },
  { node_title: "Systems Engineering",   scope: "quarterly", title: "Complete baseline benchmark data collection",             target: 1,  unit: "milestone",  xp_reward: 50 },
  { node_title: "Portfolio",             scope: "quarterly", title: "3 documented engineering case studies live on portfolio", target: 3,  unit: "projects",   xp_reward: 50 },
  { node_title: "Graduate Applications", scope: "quarterly", title: "Send targeted research inquiry emails to 5 faculty leads", target: 5,  unit: "emails",     xp_reward: 50 },
  { node_title: "Graduate Applications", scope: "quarterly", title: "Identify and apply to 2 relevant engineering grants",    target: 2,  unit: "entries",    xp_reward: 50 },
  { node_title: "Fitness",               scope: "quarterly", title: "Establish consistent 4x/week training habit",            target: 1,  unit: "habit",      xp_reward: 50 },
  { node_title: "Creative",              scope: "quarterly", title: "Complete 3 published writing or art pieces",             target: 3,  unit: "posts",      xp_reward: 50 },
  { node_title: "Financial",             scope: "quarterly", title: "Map graduate funding plan and scholarship requirements", target: 1,  unit: "plan",       xp_reward: 50 },

  // ── YEARLY ───────────────────────────────────────────────────────────────────
  { node_title: "Research Paper",        scope: "yearly", title: "Submit research manuscript to peer-reviewed venue",         target: 1,  unit: "submission",   xp_reward: 50 },
  { node_title: "Systems Engineering",   scope: "yearly", title: "Submit applied systems paper or technical demo",           target: 1,  unit: "submission",   xp_reward: 50 },
  { node_title: "Hardware Prototyping",  scope: "yearly", title: "Complete hardware build documented end-to-end",            target: 1,  unit: "project",      xp_reward: 50 },
  { node_title: "Portfolio",             scope: "yearly", title: "Portfolio fully populated with 4 real engineering builds", target: 4,  unit: "projects",     xp_reward: 50 },
  { node_title: "Graduate Applications", scope: "yearly", title: "Submit complete shortlist of graduate applications",       target: 8,  unit: "applications", xp_reward: 50 },
  { node_title: "Graduate Applications", scope: "yearly", title: "Complete required language and standardized test scores",  target: 1,  unit: "milestone",    xp_reward: 50 },
  { node_title: "Graduate Applications", scope: "yearly", title: "Obtain official transcripts and registrar documents",      target: 1,  unit: "document",     xp_reward: 50 },
  { node_title: "Graduate Applications", scope: "yearly", title: "Secure at least 2 strong recommendation letters",          target: 2,  unit: "letters",      xp_reward: 50 },
  { node_title: "Lab Research",          scope: "yearly", title: "Deliver validated experimental or simulation contribution",target: 1,  unit: "milestone",    xp_reward: 50 },
  { node_title: "Fitness",               scope: "yearly", title: "Build consistent year-round strength and mobility base",   target: 1,  unit: "year",         xp_reward: 50 },
  { node_title: "Creative",              scope: "yearly", title: "Complete 12 essays or creative artifacts for archive",     target: 12, unit: "posts",        xp_reward: 50 },
  { node_title: "Financial",             scope: "yearly", title: "Submit primary merit scholarship and fellowship filings",  target: 2,  unit: "applications", xp_reward: 50 },

  // ── 5-YEAR ───────────────────────────────────────────────────────────────────
  { node_title: "Graduate Applications", scope: "5yr", title: "Complete specialized MSc or graduate engineering degree",      target: 1,   unit: "degree",      xp_reward: 750  },
  { node_title: "Hardware Prototyping",  scope: "5yr", title: "Ship production hardware product - first 100 units deployed",  target: 100, unit: "units",       xp_reward: 1000 },
  { node_title: "Systems Engineering",   scope: "5yr", title: "Deploy real-world energy or automation system in the field",   target: 1,   unit: "deployment",  xp_reward: 1000 },
  { node_title: "Product Design",        scope: "5yr", title: "Launch an original human-centered hardware or software tool", target: 1,   unit: "launch",      xp_reward: 750  },
  { node_title: "Financial",             scope: "5yr", title: "Generate first independent revenue from a shipped product",    target: 1,   unit: "milestone",   xp_reward: 1000 },
  { node_title: "Financial",             scope: "5yr", title: "Build durable savings runway and financial autonomy",          target: 1,   unit: "milestone",   xp_reward: 1000 },
  { node_title: "Creative",              scope: "5yr", title: "Maintain an ongoing creative practice across art or writing",  target: 1,   unit: "practice",    xp_reward: 500  },
  { node_title: "Fitness",               scope: "5yr", title: "Sustain peak functional strength and athletic conditioning",   target: 1,   unit: "milestone",   xp_reward: 750  },
  { node_title: "Portfolio",             scope: "5yr", title: "Engineering portfolio leads to speaking or lab collaboration", target: 1,   unit: "recognition", xp_reward: 750  },
];

// ── Habits ────────────────────────────────────────────────────────────────────

export const DEFAULT_HABITS = [
  { title: "Morning movement - resistance bands or walk, minimum 15 minutes",     frequency: "daily",  xp_reward: 15 },
  { title: "Hit protein target for the day",                                       frequency: "daily",  xp_reward: 10 },
  { title: "One Pomodoro session on the top Focus Board item",                     frequency: "daily",  xp_reward: 20 },
  { title: "Read one paper, article, or chapter - anything that feeds curiosity",  frequency: "daily",  xp_reward: 10 },
  { title: "No doom scrolling before 10am - protect morning brain",               frequency: "daily",  xp_reward: 10 },
  { title: "Weekly review - update Focus Board, check deadlines, clear backburner",frequency: "weekly", xp_reward: 30 },
  { title: "Contact home - call or message family",                               frequency: "weekly", xp_reward: 15 },
  { title: "One act of creative output - sketch, write, make anything",           frequency: "weekly", xp_reward: 20 },
];

// ── Focus Board (max 3 active) ────────────────────────────────────────────────

export const DEFAULT_FOCUS_ITEMS = [
  {
    title: "Literature Survey & Research Paper",
    category: "research",
    why_now: "Build a structured reference library in Zotero and draft the core methodology and comparison tables.",
  },
  {
    title: "Hardware Prototype & PCB Schematic",
    category: "academic",
    why_now: "Finalize schematic capture, footprints, and design-rule checks so the revision 1 board is ready for fabrication.",
  },
  {
    title: "Engineering Portfolio Case Study",
    category: "portfolio",
    why_now: "Document problem framing, design tradeoffs, schematics, and measured test outcomes into a clear public case study.",
  },
];

// ── Backburner ────────────────────────────────────────────────────────────────

export const DEFAULT_BACKBURNER = [
  {
    title: "Open-Source Hardware Tooling",
    why_deferred: "Keep primary sprint focused on active research writing and board bring-up before starting auxiliary utilities.",
    context_snapshot:
      "Modular benchtop test harness and fixture documentation. Strong portfolio and community utility candidate once current prototype validation wraps.",
  },
  {
    title: "Research Lab Visit & Fellowship Outreach",
    why_deferred: "Defer outreach wave until at least one portfolio case study and draft manuscript abstract are ready to link.",
    context_snapshot:
      "Identify 5 aligned research groups working on power electronics, embedded systems, or sustainable product engineering. Prepare concise project summary and CV.",
  },
  {
    title: "Long-Form Engineering Field Notes Series",
    why_deferred: "Hold multi-part writing series until active lab experiments produce reproducible benchmarks.",
    context_snapshot:
      "Compile lab schematics, debugging lessons, and systems thinking essays into a coherent technical writing archive.",
    revisit_after: futureIsoDate(90),
  },
];

// ── Milestones ────────────────────────────────────────────────────────────────

export const DEFAULT_MILESTONES = [
  { title: 'Publish first engineering case study to portfolio', deadline: futureIsoDate(30), status: 'upcoming', xp_reward: 150 },
  { title: 'Complete research manuscript or graduate application package', deadline: futureIsoDate(90), status: 'upcoming', xp_reward: 200 }
];

// ── Curriculum ────────────────────────────────────────────────────────────────

export const DEFAULT_CURRICULUM = [
  // ── CAREER ──
  {
    node_title: "Career",
    title: "PCB Design with KiCad",
    description: "Schematic capture, PCB layout, and manufacturing workflow fundamentals",
    topics: [
      "KiCad project setup and library management",
      "Schematic capture - components, nets, power symbols",
      "Footprint assignment and custom footprint creation",
      "PCB layout - placement, routing, design rules",
      "BOM generation and fabrication ordering workflow",
      "Design review checklist and documentation",
    ],
  },
  {
    node_title: "Career",
    title: "Portfolio & Design Thinking",
    description: "Building a portfolio that tells engineering stories",
    topics: [
      "Case study structure - problem, process, outcome",
      "Technical photography and diagram creation",
      "Modern static portfolio site architecture",
      "Writing design rationale for non-technical readers",
      "Deploying and maintaining portfolio builds",
    ],
  },
  {
    node_title: "Career",
    title: "Graduate Application Strategy",
    description: "Systematic approach to MSc and research program applications",
    topics: [
      "Program shortlisting - fit, curriculum, and funding",
      "SOP writing - narrative arc and differentiation",
      "Cold emailing faculty - template and tracking",
      "Scholarship mapping - merit and Erasmus Mundus options",
      "Transcripts, MOI, and official document logistics",
      "Recommendation letter coordination",
    ],
  },
  // ── ACADEMIC ──
  {
    node_title: "Academic",
    title: "Power Electronics & Control Modeling",
    description: "Converter topologies, simulation, and research writing workflow",
    topics: [
      "Isolated bidirectional converter topologies and operating modes",
      "Phase-shift modulation strategies and efficiency tradeoffs",
      "Small-signal modeling and transfer functions",
      "MATLAB/Simulink simulation and validation",
      "Literature survey methodology using Zotero",
      "IEEE paper writing format and LaTeX template",
    ],
  },
  {
    node_title: "Academic",
    title: "Semester Coursework",
    description: "Core engineering modules, laboratory work, and exam preparation",
    topics: [
      "Core power systems and control theory fundamentals",
      "Microprocessor and embedded laboratory experiments",
      "Elective coursework and assignment tracking",
      "Lab exam preparation and viva defense",
    ],
  },
  // ── SELF ──
  {
    node_title: "Self",
    title: "Strength & Conditioning System",
    description: "Progressive overload, functional strength, and recovery",
    topics: [
      "Resistance selection and progression chart",
      "Full body compound movements - squats, rows, press",
      "Progressive overload tracking - reps, sets, resistance",
      "Protein target calculation and meal planning",
      "Recovery and mobility work",
    ],
  },
  {
    node_title: "Self",
    title: "Creative Practice & Writing",
    description: "Developing a disciplined writing and visual storytelling habit",
    topics: [
      "Editorial setup and publishing workflow",
      "Finding your writing voice - engineering meets sustainability",
      "Technical illustration and storytelling craft",
      "Building a consistent creative schedule",
      "Peer feedback and revision discipline",
    ],
  },
  {
    node_title: "Self",
    title: "Financial Independence Roadmap",
    description: "Budgeting, funding strategy, and sustainable autonomy",
    topics: [
      "Revenue model brainstorming - product vs service",
      "Scholarship and funding gap analysis",
      "Basic financial literacy - budgeting, saving rate",
      "Independent product validation and launch strategy",
    ],
  },
];

// ── Leveling System ───────────────────────────────────────────────────────────

export const TIERS = [
  "Stargazer", "Apprentice Inventor", "Circuit Weaver", "Signal Architect",
  "Logic Designer", "Hardware Tinkerer", "Embedded Coder", "System Planner",
  "Renaissance Engineer", "Polaris Navigator", "Constellation Maker", "Da Vinci Inheritor",
  "Algorithmic Alchemist", "Dynamic Modeler", "Quantum Engineer", "Celestial Cartographer",
  "Cosmic Architect", "Galaxy Weaver", "Infinite Explorer", "Ascended Visionary"
];

export const getLevelInfo = (xp) => {
  // XP required to reach Level L is 15 * L^2
  // Therefore, Level = floor(sqrt(xp / 15))
  // Level 1: 0 - 59 XP, Level 2: 60 - 134 XP...
  const level = Math.max(1, Math.floor(Math.sqrt(xp / 15)));
  const nextLevel = level + 1;
  
  const currentMinXp = 15 * Math.pow(level, 2);
  const nextMinXp = 15 * Math.pow(nextLevel, 2);
  
  // Real progress between current and next level
  // Since level is derived from floor(sqrt(xp/15)), at Level 1, minXp is 15, but you can have 0 XP. 
  // Let's adjust floor boundary: The actual XP requirement for Level L is 15 * L^2
  // Wait, if xp = 0, level = 0. But we enforce Math.max(1, ...).
  // So for Level 1, the range is 0 to 59. 
  const effectiveCurrentMinXp = level === 1 ? 0 : currentMinXp;
  
  let progress = ((xp - effectiveCurrentMinXp) / (nextMinXp - effectiveCurrentMinXp)) * 100;
  progress = Math.max(0, Math.min(100, progress));

  const tierIdx = Math.min(Math.floor((level - 1) / 10), TIERS.length - 1);
  const tierName = TIERS[tierIdx];
  const grade = 10 - ((level - 1) % 10);
  const name = `${tierName}, Grade ${grade}`;

  // Calculate next tier info to show exactly what's next
  const nextTierIdx = Math.min(Math.floor((nextLevel - 1) / 10), TIERS.length - 1);
  const nextTierName = TIERS[nextTierIdx];
  const nextGrade = 10 - ((nextLevel - 1) % 10);
  const nextName = `${nextTierName}, Grade ${nextGrade}`;

  return {
    current: { level, name, minXp: effectiveCurrentMinXp },
    next: { level: nextLevel, name: nextName, minXp: nextMinXp },
    progress
  };
}
