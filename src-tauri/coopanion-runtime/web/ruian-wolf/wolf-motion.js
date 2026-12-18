import { chooseGaitPose } from "../raster-gait.js";
// Starry Wolf's own pose vocabulary. The Coopanion kit still owns geometry, physics and input.
const originals = { idle: "pet_idle.png", drink: "pet_drinking.png", alert: "pet_alert.png", sleep: "pet_sleepy.png" };
export const stockExpressions = ["neutral", "happy", "wink", "love", "shy", "surprised", "angry", "sad", "sleepy", "thinking", "smug", "pout", "worried", "determined", "flustered", "scared", "excited", "cry", "confused"];
export const stockMotions = ["stand", "jump", "hop", "look", "turn", "nod", "shake", "spin", "sit", "sleep", "dizzy", "walk", "run", "wave", "bow", "shiver", "flap", "dance"];

const cues = {
  // time is in seconds; steps denote actual sprite changes, not counted as extra actions.
  idle: [1.0, ["idle"]], drink: [2.2, ["drink", "water", "drink"]], alert: [1.1, ["alert", "salute"]],
  neutral: [1.0, ["idle"]], happy: [1.3, ["happy", "happy-alt"]], wink: [.72, ["wink", "happy"]],
  love: [1.4, ["love", "shy"]], shy: [1.2, ["shy"]], surprised: [1.25, ["alert", "peek"]],
  angry: [1.35, ["angry"]], sad: [1.4, ["sad"]], sleepy: [1.4, ["sleepy", "yawn"]],
  thinking: [1.5, ["think"]], smug: [1.35, ["smug"]], pout: [1.4, ["pout"]],
  worried: [1.35, ["worried"]], determined: [1.55, ["determined"]], flustered: [1.15, ["flustered"]],
  scared: [1.1, ["scared", "brace"]], excited: [1.45, ["excited", "celebrate"]], cry: [1.6, ["cry", "sad"]],
  confused: [1.4, ["confused"]], stand: [.75, ["idle"]], look: [1.1, ["peek", "idle"]],
  turn: [.9, ["idle", "peek", "brace"]], nod: [.9, ["salute", "bow"]], shake: [.92, ["confused", "idle"]],
  spin: [1.0, ["brace", "peek"]], sit: [.92, ["sit"]], sleep: [2.2, ["sleep"]],
  dizzy: [1.05, ["dizzy"]], wave: [1.25, ["salute", "happy-alt", "salute"]], bow: [1.1, ["bow", "idle"]],
  shiver: [1.0, ["shiver", "brace"]], flap: [1.0, ["flight", "brace"]], dance: [1.4, ["dance-a","dance-b","dance-a","dance-b"]],
  jump: [1.0, ["brace","flight","land"]], hop: [.85, ["dangle","flight","happy"]],
  walk: [1.1, ["step-a","step-b","step-a","step-b"]], run: [1.1, ["run-a","run-b","run-a","run-b"]],
  "wolf-arrive": [.92, ["brace", "salute", "happy"]], "wolf-pat": [1.05, ["pat", "happy-alt"]],
  "wolf-focus": [2.05, ["focus", "write", "focus"]], "wolf-break": [1.7, ["break", "stretch"]],
  "wolf-finish": [1.65, ["timer", "celebrate", "happy"]], "wolf-approval": [2.1, ["approval", "worried"]],
  "wolf-done": [1.65, ["finish", "success", "celebrate"]], "wolf-power": [2.1, ["low-power", "sleepy"]],
  "wolf-music": [2.15, ["music", "dance-a", "dance-b", "music"]], "wolf-pause": [1.4, ["music-pause", "earbud"]],
  "wolf-track": [1.52, ["earbud", "singing", "music"]], "wolf-notice": [1.42, ["bell", "mail"]],
  "wolf-calendar": [1.65, ["calendar", "reminder"]], "wolf-volume": [1.05, ["volume", "earbud"]],
  "wolf-brightness": [1.22, ["brightness", "blink"]], "wolf-input": [1.2, ["keyboard", "write"]],
  "wolf-network": [1.42, ["wifi", "search"]], "wolf-device": [1.27, ["bluetooth", "earbud"]],
  "wolf-resource": [1.38, ["brace", "peek"]], "wolf-listen": [1.5, ["listen", "mic"]],
  "wolf-talk": [1.6, ["talk", "talk-open", "talk", "talk-open", "talk"]], "wolf-think": [1.75, ["think", "confused"]],
  "wolf-charge": [1.35, ["charge", "happy-alt"]], "wolf-mute": [1.2, ["mute", "earbud"]],
  "wolf-offline": [1.5, ["offline", "worried"]], "wolf-unplug": [1.35, ["earbud", "search", "confused"]],
  "wolf-morning": [1.8, ["morning", "stretch", "salute"]],
  "wolf-read": [1.55, ["read", "think", "read"]],
  "wolf-task": [1.45, ["task", "determined", "focus"]],
  "wolf-snack": [1.6, ["hungry", "snack", "happy"]],
  "wolf-snooze": [1.65, ["yawn", "snooze", "sleep"]],
  "wolf-video": [1.6, ["video", "blink", "video"]],
  "wolf-call": [1.55, ["call", "listen", "talk"]],
  "wolf-reject": [1.35, ["reject", "shy"]],
  "wolf-download": [1.55, ["download", "task", "success"]],
  "wolf-upload": [1.55, ["upload", "salute", "success"]],
  "wolf-water": [2.35, ["drink", "water", "drink"]], "wolf-water-done": [1.47, ["hydrated", "happy", "happy-alt"]],
};
const names = new Set(Object.values(cues).flatMap(([, frames]) => frames));
for (const extra of ["grab","dangle","swing","fall","land","step-a","step-b","run-a","run-b","listen","talk","talk-open","blink","charge","volume","mute","offline","call","reject","download","upload","read","task","morning","hungry","snack","snooze","video"]) names.add(extra);
export const knownPoses = Object.freeze([...names]);
export function wolfFile(pose) {
  if (!names.has(pose)) return originals.idle;
  if (Object.hasOwn(originals, pose)) return originals[pose];
  return "wolf-" + pose + ".webp";
}
export const clipForWolfAction = (name) => Object.hasOwn(cues, name) ? cues[name] : null;
export const isWolfMotion = (name) => stockMotions.includes(name);
export const wolfSpecials = Object.keys(cues).filter(name => name.startsWith("wolf-"));

const fallbackArt = {
  grab:"alert", dangle:"idle", swing:"alert", flight:"alert", fall:"alert", land:"idle", brace:"alert",
  "low-power":"sleep", sleepy:"sleep", water:"drink", break:"sleep", "talk-open":"idle", blink:"idle", worried:"alert",
  "step-a":"idle","step-b":"idle","run-a":"idle","run-b":"idle", peeking:"idle", bell:"alert", mail:"alert",
  offline:"alert", system:"alert", keyboard:"idle", "music-pause":"idle",
};
export const fallbackWolfPose = (name) => Object.hasOwn(fallbackArt, name) ? fallbackArt[name] : "idle";

const at = (t, hz) => Math.floor(Math.max(0, t) * hz) % 2;
const repeating = (t, a, b, hz) => at(t, hz) ? b : a;
const heavy = new Set(["drag","air","land","dizzy"]);
export function chooseWolfPose(frame, state) {
  const mode = frame?.mode, elapsed = Math.max(0, frame?.modeT || 0), t = state.now;
  const chill = state.low;
  if (mode === "drag") return elapsed < .17 ? "grab" : !chill && Math.abs(frame.tilt ?? 0) > 11 ? "swing" : "dangle";
  if (mode === "air") return elapsed > .29 ? "fall" : "flight";
  if (mode === "land") return elapsed < .13 ? "brace" : "land";
  if (mode === "dizzy") return "dizzy";
  const gait = chooseGaitPose(frame,chill,"idle",["step-a","step-b"],["run-a","run-b"]);
  if (gait) return gait; // listening or a cue never replaces a travelling pair of feet
  if (mode === "wake" && !state.cue) return elapsed < .18 ? "morning" : "stretch";
  if (mode === "sleep" && !state.cue) return "sleep";
  if (state.listening) return "listen";
  if ((frame?.talk ?? 0) > .18) return chill ? "talk" : repeating(t, "talk-open", "talk", 9);
  if (state.thinking) return "think";
  if (state.cue) {
    const [len, frames] = cues[state.cue.word];
    const age = t - state.cue.at;
    if (age < len) {
      if (chill) return frames[0];
      return frames[Math.min(frames.length-1, Math.floor(Math.max(0, age) / len * frames.length))];
    }
  }
  if (mode === "sleep") return "sleep";
  if (mode === "walk" || mode === "run") return mode === "walk" ? (chill ? "step-a" : repeating(t,"step-a","step-b",7)) : (chill ? "run-a" : repeating(t,"run-a","run-b",10));
  if (mode === "dance") return chill ? "dance-a" : repeating(t,"dance-a","dance-b",6);
  if (mode === "sit" || (frame?.sit ?? 0) > .75) return "sit";
  if ((frame?.drowse ?? 0) > .6) return "sleepy";
  if (!chill && (frame?.blink ?? 0) > .53) return "blink";
  return "idle";
}
export function makeWolfMotion(prefersReduced = () => false) {
  let now = 0, motion = "system", islandMotion = null, listening = false, thinking = false, cue = null, mode = "idle", docked=false;
  return {
    update(dt) { if (Number.isFinite(dt) && dt >= 0) now += Math.min(.15, dt); },
    signal(value) {
      if (value.motion === "system" || value.motion === "low" || value.motion === "medium" || value.motion === "high") motion=value.motion;
      if (value.islandMotion === null || ["low", "medium", "high"].includes(value.islandMotion)) islandMotion = value.islandMotion;
      if (typeof value.listening === "boolean") listening=value.listening;
      if (typeof value.thinking === "boolean") thinking=value.thinking;
      if (typeof value.islandDocked === "boolean") docked=value.islandDocked;
    },
    word(word) {
      if (!clipForWolfAction(word)) return false;
      cue = {word, at: now, low: islandMotion === "low"};
      islandMotion = null; return true;
    },
    pose(frame) {
      mode=frame?.mode ?? "idle";
      return chooseWolfPose(frame, { now, low:motion==="low"||prefersReduced()||Boolean(cue?.low && now-cue.at<cues[cue.word][0]), listening, thinking, cue });
    },
    get upcoming() {
      if (!cue || now - cue.at > cues[cue.word][0]) return [];
      const [len, frames] = cues[cue.word], age = Math.max(0, now - cue.at);
      const index = Math.min(frames.length - 1, Math.floor(age / len * frames.length));
      return [...new Set(frames.slice(index, index + 3))];
    },
    get reduced() { return motion === "low" || islandMotion === "low" || prefersReduced(); },
    get docked() { return docked; },
    get physical() { return heavy.has(mode); },
  };
}
