import { FOOT_CONTACT, WALKING, groundedTilt, setFooting } from "../raster-gait.js";
import { clipForWolfAction, fallbackWolfPose, isWolfMotion, makeWolfMotion, wolfFile, wolfSpecials } from "./wolf-motion.js";
const svg = "http://www.w3.org/2000/svg";
const stageSet = new Set(["jump", "hop", "walk", "run", "spin", "flap"]);
const states = {
  idle: { expression: { like: "neutral" } },
  drink: { expression: { like: "happy" } },
  alert: { expression: { like: "surprised" } },
};
for (const word of wolfSpecials) states[word] = { expression: { like: "neutral" } };
export function partAt({x, y}) {
  if (y < 67) return x < 128 ? "left_ear" : "right_ear";
  if (y < 142) return "head";
  return x > 185 ? "tail" : "jacket";
}
export function createWolfBody(base, { kit, host, loadImage }) {
  const sprite = document.createElementNS(svg, "image");
  sprite.setAttribute("width", "256");
  sprite.setAttribute("height", "256");
  sprite.setAttribute("preserveAspectRatio", "xMidYMax meet");
  const motion = makeWolfMotion(() => document.defaultView?.matchMedia("(prefers-reduced-motion: reduce)").matches === true);
  const uri = (pose) => new URL(wolfFile(pose), base).href;
  const originals = new Set(["idle", "sleep", "alert", "drink"]);
  const ready = new Map(); // capped decoded bitmaps; no full-pack memory spike when buying or swapping pets
  const inFlight = new Set(), missing = new Set();
  let drawn, selected, body, preview = false;
  const needsDraw = (pose) => {
    if (ready.has(pose) || inFlight.has(pose) || missing.has(pose) || inFlight.size >= 4 || !loadImage) return;
    inFlight.add(pose);
    void loadImage(uri(pose)).then((image) => {
      inFlight.delete(pose);
      ready.set(pose, image);
      while (ready.size > 9) {
        const eviction = [...ready.keys()].find(id => id !== drawn && id !== selected);
        if (!eviction) break;
        ready.delete(eviction);
      }
    }, () => { inFlight.delete(pose); missing.add(pose); });
  };
  const figure = {
    get rasterLocomotion() { return !motion.docked; },
    get groundContact() { return motion.docked ? null : FOOT_CONTACT.wolf; },
    groupTilt(mode,tilt,lean) { return groundedTilt(mode,tilt,lean,motion.docked); },
    draw(group, _face, frame) {
      if (sprite.parentNode !== group) group.appendChild(sprite);
      selected = motion.pose(frame);
      needsDraw(selected);
      if (WALKING(frame?.mode)) {
        const pair = frame.mode === "walk" ? ["step-a","step-b"] : ["run-a","run-b"];
        for (const frame of pair) needsDraw(frame);
      }
      for (const upcoming of motion.upcoming) needsDraw(upcoming);
      // Keep the last real pose while an adjacent frame decodes, instead of flashing to idle.
      const next = ready.has(selected) || originals.has(selected)
        ? selected
        : drawn && !missing.has(selected) ? drawn : fallbackWolfPose(selected);
      setFooting(sprite,"wolf",next,motion.docked);
      if (next === drawn) return;
      if (ready.has(next)) { const image=ready.get(next); ready.delete(next); ready.set(next,image); }
      sprite.setAttribute("href", uri(next));
      sprite.setAttribute("data-wolf-pose", next);
      drawn = next;
    },
    poke(point) {
      const part = partAt(point);
      // The kit returns immediately after custom poke; keep the original part and give a real visible reaction.
      if (!motion.physical) motion.word(part.endsWith("ear") ? "wink" : part === "head" ? "wolf-pat" : "happy");
      return { part };
    },
  };
  const relay = {
    ...host,
    emit(kind, data) {
      if (kind === "touch" && data?.kind === "pet" && !motion.physical) motion.word("wolf-pat");
      host.emit(kind,data);
    },
  };
  body = kit.createBody(relay, { figure, words: states });
  const act = body.do, step = body.step, set = body.set;
  body.do = (word) => {
    const demo = preview;
    preview = false;
    if (demo && !motion.physical && (word === "sit" || word === "sleep")) {
      return motion.word(word); // Previewing a rest must not leave the pet asleep indefinitely.
    }
    if (demo && !motion.physical && word !== "sleep") act("stand");
    if (clipForWolfAction(word) && !motion.physical && (motion.docked || motion.reduced) && stageSet.has(word)) {
      // A parked figure can demonstrate the motion, but must not leap out of its top-edge capsule.
      return motion.word(word);
    }
    const accepted = act(word);
    if (accepted && clipForWolfAction(word) && (!motion.physical || !isWolfMotion(word))) motion.word(word);
    return accepted;
  };
  body.step = (dt, draw) => { motion.update(dt); return step(dt,draw); };
  body.set = (value) => { if (typeof value.islandPreview === "boolean") preview = value.islandPreview; motion.signal(value); return set(value); };
  for (const pose of ["idle", "step-a", "step-b", "grab"]) needsDraw(pose);
  return body;
}
