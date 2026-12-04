/**
 * Answer normalization shared by the key matcher, the judge cache key and
 * (conceptually) the Python prototype. Deterministic and cheap.
 *
 * Steps: lowercase → trim → unify punctuation → strip possessives/articles →
 * expand a curated abbreviation map (whole-string first, then per token).
 */

const ABBREVIATIONS: Record<string, string> = {
  mi: "myocardial infarction",
  af: "atrial fibrillation",
  afib: "atrial fibrillation",
  htn: "hypertension",
  hf: "heart failure",
  chf: "congestive heart failure",
  hfref: "heart failure with reduced ejection fraction",
  cad: "coronary artery disease",
  ihd: "ischemic heart disease",
  pe: "pulmonary embolism",
  sob: "shortness of breath",
  copd: "chronic obstructive pulmonary disease",
  ckd: "chronic kidney disease",
  aki: "acute kidney injury",
  ekg: "ecg",
  lv: "left ventricular",
  rv: "right ventricular",
  lvef: "left ventricular ejection fraction",
  as: "aortic stenosis",
  ar: "aortic regurgitation",
  mr: "mitral regurgitation",
  ms: "mitral stenosis",
  tr: "tricuspid regurgitation",
  vsd: "ventricular septal defect",
  asd: "atrial septal defect",
  pda: "patent ductus arteriosus",
  tof: "tetralogy of fallot",
  tga: "transposition of the great arteries",
  wpw: "wolff parkinson white",
  svt: "supraventricular tachycardia",
  vt: "ventricular tachycardia",
  vf: "ventricular fibrillation",
  lqts: "long qt syndrome",
  hcm: "hypertrophic cardiomyopathy",
  hocm: "hypertrophic obstructive cardiomyopathy",
  dcm: "dilated cardiomyopathy",
  arvc: "arrhythmogenic right ventricular cardiomyopathy",
  arvd: "arrhythmogenic right ventricular cardiomyopathy",
  ie: "infective endocarditis",
  osa: "obstructive sleep apnea",
  pnd: "paroxysmal nocturnal dyspnea",
  jvp: "jugular venous pressure",
  jvd: "jugular venous distension",
  mra: "mineralocorticoid receptor antagonist",
  arb: "angiotensin receptor blocker",
  arbs: "angiotensin receptor blocker",
  acei: "ace inhibitor",
  aceis: "ace inhibitor",
  ccb: "calcium channel blocker",
  ccbs: "calcium channel blocker",
  bb: "beta blocker",
  bbs: "beta blocker",
  sglt2: "sglt2 inhibitor",
  sglt2i: "sglt2 inhibitor",
  tca: "tricyclic antidepressant",
  tcas: "tricyclic antidepressant",
  tapvr: "total anomalous pulmonary venous return",
  tapvd: "total anomalous pulmonary venous return",
  hlhs: "hypoplastic left heart syndrome",
  cteph: "chronic thromboembolic pulmonary hypertension",
  pah: "pulmonary arterial hypertension",
  ipah: "idiopathic pulmonary arterial hypertension",
  ild: "interstitial lung disease",
  ipf: "idiopathic pulmonary fibrosis",
  sle: "systemic lupus erythematosus",
  bav: "bicuspid aortic valve",
  mvp: "mitral valve prolapse",
  sam: "systolic anterior motion",
  icp: "intracranial pressure",
  tb: "tuberculosis",
  dm: "diabetes mellitus",
  t2dm: "type 2 diabetes mellitus",
  cabg: "coronary artery bypass graft",
  pci: "percutaneous coronary intervention",
  ivdu: "intravenous drug use",
  lfts: "liver function tests",
  nsaid: "nsaids",
  nsaids: "nsaids",
};

export function normalizeAnswer(raw: string): string {
  let s = raw.toLowerCase().trim();
  s = s.replace(/[’‘`]/g, "'");
  s = s.replace(/[^a-z0-9'\- ]/g, " ");
  s = s.replace(/-/g, " ");
  s = s.replace(/\s+/g, " ").trim();
  // possessive: "dressler's" → "dressler", "osler's nodes" → "osler nodes"
  s = s.replace(/'s\b/g, "").replace(/'\b/g, "");
  // leading article
  s = s.replace(/^(a|an|the) /, "");
  // whole-string abbreviation first ("acei" → "ace inhibitor")
  if (ABBREVIATIONS[s]) s = ABBREVIATIONS[s];
  // then per-token ("inferior mi" → "inferior myocardial infarction")
  s = s
    .split(" ")
    .map((t) => ABBREVIATIONS[t] ?? t)
    .join(" ");
  return s.replace(/\s+/g, " ").trim();
}

/** Whitespace-insensitive form, so "betablocker" == "beta blocker". */
export function compact(s: string): string {
  return s.replace(/\s+/g, "");
}
