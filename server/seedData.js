// Static, 100% synthetic demo content (fictional persona, fictional vendors, example.com links).
export const PERSONA = { name: 'Alex Rivera', first_name: 'Alex', email: 'alex@example.com', location: 'San Francisco, CA' };

// [panel, description, [[test_name, unit, refLow, refHigh, [oldest..latest]]]]  (4 draws, oldest -> newest)
export const LAB_PANELS = [
  ['Lipid Panel', 'Cholesterol and triglyceride levels', [
    ['Total Cholesterol', 'mg/dL', 125, 200, [188, 192, 195, 197]],
    ['LDL Cholesterol', 'mg/dL', 0, 100, [112, 118, 124, 131]],
    ['HDL Cholesterol', 'mg/dL', 40, 100, [52, 54, 55, 56]],
    ['Triglycerides', 'mg/dL', 0, 150, [118, 104, 96, 92]],
    ['Apolipoprotein B', 'mg/dL', 40, 90, [78, 80, 82, 84]],
  ]],
  ['Hormone Panel', 'Hormone levels', [
    ['Testosterone, Total', 'ng/dL', 264, 916, [520, 548, 561, 574]],
    ['Testosterone, Free', 'pg/mL', 47, 244, [96, 101, 104, 108]],
    ['Estradiol', 'pg/mL', 10, 40, [24, 26, 25, 27]],
    ['Cortisol, AM', 'mcg/dL', 6.2, 19.4, [14.2, 13.1, 12.8, 12.4]],
    ['Sex Hormone Binding Globulin', 'nmol/L', 10, 57, [34, 33, 35, 36]],
    ['DHEA Sulfate', 'mcg/dL', 71, 375, [244, 252, 249, 260]],
  ]],
  ['Thyroid Function', 'Thyroid hormone levels', [
    ['TSH', 'mIU/L', 0.45, 4.5, [3.1, 3.7, 4.2, 4.8]],
    ['T4, Free', 'ng/dL', 0.82, 1.77, [1.18, 1.15, 1.12, 1.09]],
    ['T3, Free', 'pg/mL', 2.0, 4.4, [3.2, 3.1, 3.1, 3.0]],
    ['Thyroid Peroxidase Antibodies', 'IU/mL', 0, 34, [12, 11, 13, 12]],
  ]],
  ['Metabolic Panel', 'Basic metabolic function', [
    ['Glucose, Fasting', 'mg/dL', 70, 99, [92, 95, 98, 103]],
    ['Hemoglobin A1c', '%', 4.0, 5.6, [5.2, 5.3, 5.3, 5.4]],
    ['Insulin, Fasting', 'uIU/mL', 2.6, 24.9, [6.8, 7.4, 7.9, 8.1]],
    ['Uric Acid', 'mg/dL', 3.8, 8.4, [5.1, 5.3, 5.2, 5.4]],
  ]],
  ['Liver Function', 'Liver enzymes and function', [
    ['ALT', 'IU/L', 0, 44, [22, 24, 23, 25]],
    ['AST', 'IU/L', 0, 40, [21, 22, 22, 23]],
    ['Alkaline Phosphatase', 'IU/L', 44, 121, [64, 66, 65, 67]],
    ['Bilirubin', 'mg/dL', 0, 1.2, [0.6, 0.7, 0.6, 0.7]],
    ['Albumin', 'g/dL', 3.5, 5.0, [4.5, 4.4, 4.5, 4.6]],
  ]],
  ['Kidney Function', 'Kidney health markers', [
    ['Creatinine', 'mg/dL', 0.76, 1.27, [0.94, 0.95, 0.97, 0.96]],
    ['BUN', 'mg/dL', 6, 24, [14, 15, 15, 16]],
    ['eGFR', 'mL/min/1.73m2', 59, 120, [104, 103, 102, 103]],
    ['Cystatin C', 'mg/L', 0.52, 1.23, [0.84, 0.85, 0.86, 0.85]],
  ]],
  ['Complete Blood Count', 'Blood cell counts', [
    ['Hemoglobin', 'g/dL', 13.0, 17.7, [14.8, 14.9, 15.0, 15.1]],
    ['Hematocrit', '%', 37.5, 51.0, [44.0, 44.4, 44.8, 45.1]],
    ['White Blood Cell Count', 'x10E3/uL', 3.4, 10.8, [5.6, 5.9, 5.7, 5.8]],
    ['Platelet Count', 'x10E3/uL', 150, 450, [238, 244, 241, 246]],
    ['Red Blood Cell Count', 'x10E6/uL', 4.14, 5.8, [4.9, 4.9, 5.0, 5.0]],
  ]],
  ['Electrolytes', 'Electrolyte balance', [
    ['Sodium', 'mmol/L', 134, 144, [139, 140, 139, 140]],
    ['Potassium', 'mmol/L', 3.5, 5.2, [4.3, 4.4, 4.2, 4.3]],
    ['Chloride', 'mmol/L', 96, 106, [101, 102, 101, 102]],
    ['Carbon Dioxide', 'mmol/L', 20, 29, [25, 24, 25, 26]],
    ['Calcium', 'mg/dL', 8.7, 10.2, [9.5, 9.6, 9.5, 9.6]],
  ]],
  ['Vitamins & Minerals', 'Essential nutrient levels', [
    ['Vitamin D', 'ng/mL', 30, 100, [34, 31, 27, 24]],
    ['Vitamin B12', 'pg/mL', 232, 1245, [610, 588, 574, 560]],
    ['Ferritin', 'ng/mL', 30, 400, [58, 49, 41, 27]],
    ['Magnesium', 'mg/dL', 1.6, 2.3, [2.0, 2.0, 2.1, 2.0]],
    ['Folate', 'ng/mL', 3.0, 20.0, [11.2, 10.8, 11.5, 11.0]],
  ]],
];
export const LAB_DRAW_DAYS_AGO = [250, 165, 105, 70]; // oldest -> newest
export const LAB_PROVIDER = 'Example Diagnostics Lab';

export const PROTOCOLS = [
  ['Vitamin D3 + K2 Support', 'Raise 25-OH vitamin D back into the optimal range', 'active', 40],
  ['Sleep Consistency', 'Fixed wake time, screens off 45 min before bed', 'active', 120],
  ['Zone 2 Cardio', '3 x 40 min easy aerobic sessions per week', 'active', 95],
  ['Mediterranean-style Nutrition', 'Lower LDL through fiber and unsaturated fats', 'active', 60],
  ['Morning Sunlight Walk', '10-minute outdoor walk after waking', 'completed', 200],
];

export const AGENT_PLANS = [
  ['orchestrator', 'Orchestrator Pool', 'Shared usage pool across the orchestrator bot and scheduled routines', '$30/mo', 46, 'Resets weekly · sample'],
  ['coding', 'Coding Assistant', 'Local CLI execution for small and medium tasks', '$40/mo', 31, 'Weekly reset Fri · sample'],
  ['chat', 'Team Chat Assistant', '2 seats · general drafting and research', '$50/mo', 25, 'Renews 1st of month · sample'],
];
export const AGENT_ROUTINES = [
  ['Orchestrator Bot', 'Pooled model · shared pool', 142, 38, '$$', 'Active'],
  ['Inbox Triage', 'Mid-size model · local CLI', 21, 12, '$', 'Scheduled'],
  ['Trip Planner', 'Small model · local CLI', 34, 6, '$', 'Active'],
  ['Health Digest', 'Mid-size model · local CLI', 9, 8, '$$', 'Scheduled'],
  ['Budget Coach', 'Chat assistant · team seat', 15, 11, '$$', 'Idle'],
  ['Scout', 'Pooled model · shared pool', 58, 9, '$', 'Active'],
  ['AI Ecosystem Watch (daily)', 'Pooled model · radar routine', 7, 5, '$', 'Scheduled'],
  ['Weekly Ecosystem Review', 'Mid-size model · radar routine', 1, 11, '$$', 'Scheduled'],
];
export const AGENT_KPIS = { est_saved: '$50', est_saved_caption: 'vs. previous tooling · sample' };

export const RADAR_GROUPS = {
  ai_platforms: ['Northwind AI', 'Lumen Labs', 'Orbit Models', 'Helix Research'],
  tooling_areas: [
    { key: 'coding_agents', label: 'Coding Agents', description: 'Autonomous and assisted software-engineering tools' },
    { key: 'open_source', label: 'Open-Source Tooling', description: 'Libraries, runtimes and frameworks worth tracking' },
    { key: 'evals', label: 'Evals & Observability', description: 'Testing, tracing and quality measurement for AI apps' },
    { key: 'local_inference', label: 'Local & Edge Inference', description: 'Running models on your own hardware' },
  ],
};
export const SEC_AI = 'AI Platform Evolution';
export const SEC_TOOL = 'Developer Tooling & Open Source';

// [daysAgo, vendor, section, area, decision, title, summary, takeaways[], status, reviewed]
export const RADAR_ITEMS = [
  [0, 'Northwind AI', SEC_AI, null, 'Action required', 'Northwind retires its v2 completions endpoint on a fixed date',
    'The legacy endpoint is scheduled for removal; apps still calling it will get errors after the cutoff.',
    ['Audit scripts and agents for the legacy endpoint name', 'Migration is a one-line change plus a response-shape tweak', 'Pin the new model version to avoid silent behavior changes'], 'Announced', 0],
  [0, 'CodeLoom', SEC_TOOL, 'coding_agents', 'Worth testing', 'CodeLoom 3.0 adds parallel background agents for refactors',
    'Runs several scoped refactor tasks at once in isolated worktrees and opens a review summary for each.',
    ['Good fit for dependency upgrades across many small packages', 'Needs a clean git state; run it on a branch', 'Try on one low-risk repo before wider use'], 'Released', 0],
  [1, 'Lumen Labs', SEC_AI, null, 'Worth testing', 'Lumen releases a smaller, cheaper model tier with long context',
    'A compact model positioned for high-volume extraction and classification, with a very large context window.',
    ['Benchmark against your current extraction prompts', 'Cost per million tokens is roughly a third of the flagship tier', 'Context length helps for whole-document tasks'], 'Released', 0],
  [1, 'OpenForge', SEC_TOOL, 'open_source', 'Watch', 'OpenForge 1.4 ships a typed plugin API',
    'The plugin system now has stable TypeScript types and a deprecation policy.',
    ['Stable API reduces upgrade churn', 'Revisit if the plugin ecosystem keeps growing'], 'Released', 0],
  [2, 'TraceBox', SEC_TOOL, 'evals', 'Worth testing', 'TraceBox adds one-click regression suites from production traces',
    'Turn real prompt/response pairs into repeatable eval sets and diff them across model versions.',
    ['Cheapest way to catch prompt regressions after a model swap', 'Runs locally; traces stay on disk', 'Start with 20 representative traces'], 'Released', 0],
  [3, 'Orbit Models', SEC_AI, null, 'Watch', 'Orbit previews a native tool-calling mode',
    'Early-access preview of structured tool calls without prompt scaffolding.',
    ['Preview only, no pricing yet', 'Compare against current JSON-schema prompting once generally available'], 'Preview', 0],
  [3, 'LocalRunner', SEC_TOOL, 'local_inference', 'Worth testing', 'LocalRunner 0.9 speeds up on-device inference for laptops',
    'Quantized runtime improvements make mid-size models usable on a laptop without a discrete GPU.',
    ['Handy for offline summarization of private notes', 'Expect a quality drop versus hosted frontier models', 'Check memory use before running alongside a browser'], 'Released', 0],
  [4, 'Helix Research', SEC_AI, null, 'Watch', 'Helix publishes a paper on reliable long-horizon agents',
    'Describes a planning-and-checkpoint loop that cuts failure rates on multi-step tasks.',
    ['Mostly research; no product yet', 'The checkpointing idea is easy to copy in homegrown agents'], 'Research', 0],
  [5, 'Pipekit', SEC_TOOL, 'open_source', 'Action required', 'Pipekit patches a dependency-confusion issue in its installer',
    'A security advisory affects installs that resolve internal package names from the public registry.',
    ['Upgrade to the patched release this week', 'Check lockfiles for unexpected package sources', 'No known exploitation reported'], 'Advisory', 0],
  [6, 'CodeLoom', SEC_TOOL, 'coding_agents', 'Watch', 'CodeLoom community benchmark shows mixed results on large monorepos',
    'Independent runs show strong small-repo performance but slower, costlier runs on very large repositories.',
    ['Not a blocker for small projects', 'Re-check after the next minor release'], 'Community', 1],
  [7, 'Northwind AI', SEC_AI, null, 'Action required', 'Northwind changes default rate limits for new API keys',
    'Newly created keys start on a lower tier until usage history builds up.',
    ['Rotate keys deliberately, not in a rush', 'Request a limit increase before batch jobs', 'Existing keys are unaffected'], 'Announced', 1],
  [8, 'TraceBox', SEC_TOOL, 'evals', 'Watch', 'TraceBox roadmap hints at hosted team dashboards',
    'The maintainers sketched an optional hosted tier; the local tool stays open source.',
    ['Local-first remains the default', 'Only relevant if you collaborate on evals'], 'Roadmap', 0],
  [9, 'Lumen Labs', SEC_AI, null, 'Watch', 'Lumen adds image input to its mid-tier model',
    'Screenshots and scanned documents can now be passed directly in the prompt.',
    ['Could simplify receipt and lab-report ingestion', 'Accuracy on dense tables still needs testing'], 'Released', 0],
  [10, 'LocalRunner', SEC_TOOL, 'local_inference', 'Watch', 'LocalRunner adds a simple OpenAI-style local HTTP server',
    'Expose a local model on loopback so existing client code can point at it with a base-URL change.',
    ['Keeps data on your machine', 'Bind to 127.0.0.1 only'], 'Released', 1],
  [12, 'OpenForge', SEC_TOOL, 'open_source', 'Worth testing', 'OpenForge CLI scaffolds an offline-first dashboard template',
    'Generates a small Express + SQLite + React starter with local-only defaults.',
    ['Useful reference for local-first apps', 'Compare its schema conventions with your own'], 'Released', 0],
  [14, 'Orbit Models', SEC_AI, null, 'Watch', 'Orbit announces a pricing change for batch workloads',
    'Batch jobs get a discount in exchange for a longer completion window.',
    ['Good for overnight digests and nightly scans', 'Not suitable for interactive use'], 'Announced', 1],
  [17, 'Helix Research', SEC_AI, null, 'Watch', 'Helix open-sources a small evaluation harness',
    'A tiny harness for running prompt suites against several models with a single config file.',
    ['Could complement TraceBox for quick A/B checks', 'MIT licensed'], 'Released', 0],
];
