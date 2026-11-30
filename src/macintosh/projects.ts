import firewatchVideo from "./media/firewatch.mp4?url";
import firewatchLoop from "./media/firewatch-loop.mp4?url";
import firewatchPoster from "./media/firewatch-poster.webp?url";
import revampVideo from "./media/revamp.mp4?url";
import revampLoop from "./media/revamp-loop.mp4?url";
import revampPoster from "./media/revamp-poster.webp?url";

export interface MacProject {
  id: string;
  title: string;
  meta: string;
  blurb: string;
  short: string;
  tags: string[];
  liveHref?: string;
  repoHref?: string;
  image?: string;
  color: string;
  video?: { src: string; loop: string; poster: string };
}

export function liveLinkLabel(liveHref: string): string {
  return /devpost\.com/i.test(liveHref) ? "View dev post" : "View live";
}

export const MAC_PROJECTS: MacProject[] = [
  {
    id: "poddle",
    title: "Poddle",
    meta: "Sep 2026 · Three.js, Node, WebSockets, Swift",
    blurb:
      "Hack the North 2026. Wii Sports-style online pickleball where your phone (or one AirPod) is the paddle. Scan a QR code and the phone streams its motion sensors to the game, nothing to install; on a Mac, a Swift menu-bar app reads AirPod head-tracking via CoreMotion. Swings are read from orientation and rotation rate alone, with a jitter buffer and grip-independent calibration. Authoritative Node + WebSocket server with rooms, a bot and fair hit registration; three.js court in the browser.",
    short:
      "Hack the North 2026. Wii Sports-style online pickleball where your phone (or one AirPod) is the paddle. Scan a QR code and the phone streams its motion sensors to the game, nothing to install; on a Mac, a Swift menu-bar app reads AirPod head-tracking via CoreMotion.",
    tags: ["Three.js", "Node.js", "WebSockets", "Swift", "CoreMotion", "MediaPipe"],
    liveHref: "https://playpoddle.com",
    repoHref: "https://github.com/danielrltan/poddle",
    image: "/images/projects/poddle.webp",
    color: "#3a8fd8",
  },
  {
    id: "firewatch",
    title: "Firewatch",
    meta: "Nov 2026 · Python, C, QNX, MediaPipe",
    blurb:
      "Hack Western 13. X-ray vision for first responders. Two phones run MediaPipe pose detection in Safari and stream every person they see to a Raspberry Pi 5 on QNX, which fuses both views into one map of the room and draws a HUD over the wearer's camera. Someone only the second phone can see appears as a skeleton behind the wall with their distance; a person lying down pulses magenta. I built the phone page (pinhole bearings, distance from apparent height, 17 joints packed into one UDP datagram over secure WebSockets), the Python relay and the HUD design; my teammate wrote the C fusion and display on QNX.",
    short:
      "Hack Western 13. X-ray vision for first responders: two phones share what they see with a QNX Raspberry Pi, which draws people hidden behind walls into the wearer's HUD.",
    tags: ["Python", "JavaScript", "MediaPipe", "QNX", "C", "Raspberry Pi"],
    liveHref: "https://devpost.com/software/seeker-q2dzso",
    repoHref: "https://github.com/thisisunkno3n/hackwestern-13",
    image: "/images/projects/firewatch-hud.webp",
    color: "#2f8f5b",
    video: { src: firewatchVideo, loop: firewatchLoop, poster: firewatchPoster },
  },
  {
    id: "cognetech",
    title: "Cognetech",
    meta: "Jan 2026 · Python, FastAPI, Multimodal",
    blurb:
      "AI-powered video indexing + semantic search tool for clinical footage. Auto-generates timestamped behavioural annotations, cutting psychologists' manual review from hours to seconds. Python/FastAPI backend integrating TwelveLabs video models, with NO patient data storage. End-to-end (React + Three.js, deployed on Vercel/Railway).",
    short:
      "AI-powered video indexing + semantic search tool for clinical footage. Auto-generates timestamped behavioural annotations, cutting psychologists' manual review from hours to seconds.",
    tags: ["Python", "FastAPI", "Semantic Search", "Multimodal", "React"],
    liveHref: "https://devpost.com/software/cognetech",
    image: "/images/projects/cognetech.webp",
    color: "#ff4f00",
  },
  {
    id: "revamp",
    title: "Revamp",
    meta: "Jul 2025 · C++, Python, QNX",
    blurb:
      "Hack The 6ix Finalist. Plug-and-play universal BMS for second-life EV modules running on a QNX RTOS Raspberry Pi edge node. Normalised mixed-OEM telemetry and exposed a centralised fleet dashboard. Cloud analytics pipeline with FastAPI + MongoDB Atlas, Gemini-powered state-of-health estimation, physics-based PyBaMM simulator streaming packed binary over TCP for ~20K cells.",
    short:
      "Hack The 6ix Finalist. Plug-and-play universal BMS for second-life EV modules running on a QNX RTOS Raspberry Pi edge node.",
    tags: ["C++", "Python", "React", "QNX", "MongoDB", "Gemini"],
    liveHref: "https://devpost.com/software/reamp",
    image: "/images/projects/reamp.webp",
    color: "#5a3a1f",
    video: { src: revampVideo, loop: revampLoop, poster: revampPoster },
  },
  {
    id: "motrack",
    title: "MoTrack.co",
    meta: "Feb 2025 – Present · React, Node, MongoDB, Three.js",
    blurb:
      "Full-stack companion app for Supercell's mo.co: build creator, item database, tier lists and leaderboards, with client-side caching and shareable build links. Grown to 30,000+ monthly active users and a 1,500-member Discord, fed by a bot that surfaces live build data. Includes a real-time 3D character customizer (Three.js / R3F, GLTF morph targets + material swaps) with presets persisted in MongoDB.",
    short:
      "Full-stack companion app for Supercell's mo.co: build creator, item database, tier lists and leaderboards. Grown to 30,000+ monthly active users and a 1,500-member Discord.",
    tags: ["React", "TypeScript", "Node.js", "MongoDB", "Three.js", "R3F"],
    liveHref: "https://motrack.co",
    image: "/images/projects/motrack.webp",
    color: "#080828",
  },
];

export interface SkillLogo {
  label: string;
  color: string;
  cat: string;
  radius?: number;
  yOffset?: number;
}

export const SKILL_LOGOS: SkillLogo[] = [
  { label: "React",      cat: "LIB",   color: "#61DAFB", radius: 3.00, yOffset:  0.42 },
  { label: "TypeScript", cat: "LANG",  color: "#3178C6", radius: 2.90, yOffset: -0.42 },
  { label: "Three.js",   cat: "3D",    color: "#0d0e10", radius: 3.00, yOffset:  0.42 },
  { label: "R3F",        cat: "3D",    color: "#ff4f00", radius: 2.90, yOffset: -0.42 },
  { label: "Python",     cat: "LANG",  color: "#FFD43B", radius: 3.00, yOffset:  0.42 },
  { label: "FastAPI",    cat: "API",   color: "#009688", radius: 2.90, yOffset: -0.42 },
  { label: "GSAP",       cat: "LIB",   color: "#88CE02", radius: 3.00, yOffset:  0.42 },
  { label: "Blender",    cat: "3D",    color: "#F5792A", radius: 2.90, yOffset: -0.42 },
  { label: "Figma",      cat: "TOOL",  color: "#A259FF", radius: 3.00, yOffset:  0.42 },
  { label: "MongoDB",    cat: "DB",    color: "#47A248", radius: 2.90, yOffset: -0.42 },
  { label: "Docker",     cat: "INFRA", color: "#2496ED", radius: 3.00, yOffset:  0.42 },
  { label: "GLSL",       cat: "SHADER",color: "#5586A4", radius: 2.90, yOffset: -0.42 },
];
