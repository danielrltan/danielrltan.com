import { useSyncExternalStore } from "react";
import { PODDLE } from "../stats/poddle";
import firewatchVideo from "./media/firewatch.mp4?url";
import firewatchLoop from "./media/firewatch-loop.mp4?url";
import firewatchPoster from "./media/firewatch-poster.webp?url";
import revampVideo from "./media/revamp.mp4?url";
import poddleLoop from "./media/poddle-loop.mp4?url";
import motrackLoop from "./media/motrack-loop.mp4?url";
import revampLoop from "./media/revamp-loop.mp4?url";
import revampPoster from "./media/revamp-poster.webp?url";

export interface ProjectFile {
  name: string;
  body: string[];
  demo?: "jitter";
}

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
  loop?: string;
  video?: { src: string; poster: string };
  files: ProjectFile[];
}

let played = { players: 11000, hours: 2000 };
let asked = false;
const listeners = new Set<() => void>();
const over = (n: number) => (Math.floor(n / 100) * 100).toLocaleString("en");

function onPlayed(fn: () => void) {
  listeners.add(fn);
  if (!asked) {
    asked = true;
    fetch(`${PODDLE}/api/played`)
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!Number.isFinite(j?.players) || !Number.isFinite(j?.hours)) return;
        played = { players: Math.max(played.players, j.players), hours: Math.max(played.hours, j.hours) };
        listeners.forEach((l) => l());
      })
      .catch(() => {});
  }
  return () => void listeners.delete(fn);
}
export const usePlayed = () => useSyncExternalStore(onPlayed, () => played);

export function liveLinkLabel(liveHref: string): string {
  return /devpost\.com/i.test(liveHref) ? "View dev post" : "View live";
}

export const MAC_PROJECTS: MacProject[] = [
  {
    id: "poddle",
    title: "Poddle",
    meta: "Sep 2026 · Three.js, Node, WebSockets, Swift",
    get blurb() {
      return `Wii Sports-style pickleball in the browser, with your phone or one AirPod as the paddle. I started it at Hack the North 2026 and kept going after the weekend. Scan a QR code and your phone is the paddle, with nothing to install. More than ${over(played.players)} people have played for over ${over(played.hours)} hours, and it reached #25 on Product Hunt. I built all of it.`;
    },
    get short() {
      return `Wii Sports-style pickleball in the browser, with your phone or one AirPod as the paddle. More than ${over(played.players)} people have played. I started it at Hack the North 2026 and built all of it.`;
    },
    tags: ["Three.js", "Node.js", "WebSockets", "Swift", "CoreMotion", "MediaPipe"],
    liveHref: "https://playpoddle.com",
    image: "/images/projects/poddle.webp",
    loop: poddleLoop,
    color: "#3a8fd8",
    files: [
      {
        name: "Can an AirPod be a paddle?",
        body: [
          "AirPods only send motion data while they're in your ears. Turn off Automatic Ear Detection and one held in your hand keeps streaming, 50 times a second.",
          "My first Swift build printed nothing at all. macOS was blocking motion access without telling me, because the binary had no Info.plist inside it. I added the file, plus a log line for every way it can fail.",
        ],
      },
      {
        name: "It doesn't know where you are",
        body: [
          "An AirPod knows which way it's pointing. It has no idea where it is in the room.",
          "First I let turning your wrist move the player, and it felt like the game was adding movement you didn't make. Then I tried automatic footwork, like Wii Sports tennis. By the end of the weekend the laptop webcam was finding your face and moving you across the court with it.",
        ],
      },
      {
        name: "The paddle kept shaking",
        body: [
          "Readings are taken every 20 ms, but they arrived in pairs every 40 ms or so, with gaps of up to 78. Drawing the newest one made the paddle freeze and snap.",
          "Now it's drawn about 65 ms in the past, between two readings it already has. On the same recorded timing, roughness went from 565% of a frame step to 9%.",
        ],
        demo: "jitter",
      },
      {
        name: "Flicks beat real swings",
        body: [
          "I thought a fast swing was a strong swing. Then I recorded real ones. A lazy wrist flick peaks at 28 to 38 radians a second. A full arm swing only reaches 9 to 14.",
          "So the game was rewarding the wrong people. Power now comes from how far and how long your hand travels.",
        ],
      },
    ],
  },
  {
    id: "firewatch",
    title: "Firewatch",
    meta: "Nov 2026 · Python, C, QNX, MediaPipe",
    blurb:
      "Hack Western 13, team of two. It shows firefighters the people behind a wall. Two phones find people with MediaPipe and send them to a Raspberry Pi on QNX, which draws anyone the wearer can't see as a skeleton with their distance. Someone lying down pulses magenta. I built the phone page, the Python relay and the HUD design. My teammate wrote the C fusion and display on QNX.",
    short:
      "Hack Western 13. X-ray vision for first responders: two phones share what they see with a QNX Raspberry Pi, which draws people hidden behind walls into the wearer's HUD.",
    tags: ["Python", "JavaScript", "MediaPipe", "QNX", "C", "Raspberry Pi"],
    liveHref: "https://devpost.com/software/seeker-q2dzso",
    repoHref: "https://github.com/thisisunkno3n/hackwestern-13",
    image: "/images/projects/firewatch.webp",
    color: "#2f8f5b",
    loop: firewatchLoop,
    video: { src: firewatchVideo, poster: firewatchPoster },
    files: [
      {
        name: "Dropping the helmet camera",
        body: [
          "It started as a helmet with a webcam wired to a Raspberry Pi. On the Saturday I made the call to throw the webcams out and use two phones as both the cameras and the vision.",
          "Each phone finds people in its own browser and sends what it found to the Pi.",
        ],
      },
      {
        name: "Then the HUD had no background",
        body: [
          "With no webcam there was nothing behind the overlay. I recommended a top-down radar map, mostly because it was the least new work.",
          "We ended up drawing over the wearer's phone video and putting the floor plan in a corner.",
        ],
      },
      {
        name: "People drifted at the edges",
        body: [
          "To place someone on the map you need the angle to them. I first worked it out in a straight line from their position in the frame. That was fine in the middle and wrong near the edges, because a lens doesn't spread angles evenly.",
          "The fix was one arctangent. Distance comes from how tall a person looks, calibrated from 2 m away.",
        ],
      },
      {
        name: "17 joints in one packet",
        body: [
          "A skeleton is 17 points. I packed all of them into one UDP datagram, so a person arrives whole or not at all.",
          "Browsers can't send UDP. The phones talk to a small Python relay over secure WebSockets, and the relay passes it on to the Pi.",
        ],
      },
    ],
  },
  {
    id: "cognetech",
    title: "Cognetech",
    meta: "Jan 2026 · Python, FastAPI, Multimodal",
    blurb:
      "UofTHacks 13, team of four. Child psychologists timestamp behaviours in session recordings by hand. Cognetech finds those moments with TwelveLabs video models and returns a list you can search and click through. It stores no patient data and makes no diagnosis. I built the React frontend: upload, results and charts. My teammates wrote the FastAPI backend.",
    short:
      "UofTHacks 13, team of four. Finds and timestamps behaviours in child psychology session recordings, which psychologists otherwise do by hand. I built the React frontend.",
    tags: ["Python", "FastAPI", "Semantic Search", "Multimodal", "React"],
    liveHref: "https://devpost.com/software/cognetech",
    image: "/images/projects/cognetech.webp",
    color: "#ff4f00",
    files: [
      {
        name: "New idea, 6:21 pm Saturday",
        body: [
          "There's a commit from the first evening that says \"codebase refactored for new idea\". We changed projects with the hackathon already running.",
          "The new one was for child psychologists, who watch session recordings and write down the time of each behaviour by hand.",
        ],
      },
      {
        name: "Deleting the database",
        body: [
          "We had Supabase set up, then took it out. These are videos of children in clinical sessions, and the safest copy is one we never keep.",
          "The app holds no patient data of its own. It lists what happened and when, and leaves the diagnosis to the psychologist.",
        ],
      },
      {
        name: "Nothing real to test on",
        body: [
          "We couldn't use anyone's therapy recordings, so we tested with a public research dataset from Idiap.",
          "My part was the screens: uploading a video, reading the results and the charts.",
        ],
      },
    ],
  },
  {
    id: "revamp",
    title: "Revamp",
    meta: "Jul 2025 · C++, Python, QNX",
    blurb:
      "Hack The 6ix Finalist. Team of three. A battery management system for used EV modules from different makers, running on a QNX Raspberry Pi. We had no real batteries, so a PyBaMM simulation of 20,736 cells streams packed binary to the Pi over TCP. A FastAPI and MongoDB Atlas backend feeds one fleet dashboard, and Gemini estimates battery health.",
    short:
      "Hack The 6ix Finalist. Team of three. A battery management system for used EV modules from different makers, running on a QNX Raspberry Pi.",
    tags: ["C++", "Python", "React", "QNX", "MongoDB", "Gemini"],
    liveHref: "https://devpost.com/software/reamp",
    image: "/images/projects/reamp.webp",
    color: "#5a3a1f",
    loop: revampLoop,
    video: { src: revampVideo, poster: revampPoster },
    files: [
      {
        name: "We had no batteries",
        body: [
          "A battery management system needs batteries, and we didn't have any. So we simulated them in PyBaMM, which models the physics of a cell.",
          "Three packs of 6,912 cells makes 20,736, all streaming to the Raspberry Pi as packed binary over TCP.",
        ],
      },
      {
        name: "Every maker's data is different",
        body: [
          "Used modules come from different carmakers, and each reports its readings its own way.",
          "The Pi turns them all into one format first. After that, the dashboard and the health estimate only have one kind of battery to deal with.",
        ],
      },
      {
        name: "The socket we gave up on",
        body: [
          "The live connection between the Pi and our server never got reliable. With the weekend running out we went back to plain API requests.",
        ],
      },
    ],
  },
  {
    id: "motrack",
    title: "MoTrack.co",
    meta: "Feb 2025 – Present · React, Node, MongoDB, Three.js",
    blurb:
      "Full-stack companion app for Supercell's mo.co: build creator, item database, tier lists and leaderboards, with client-side caching and shareable build links. It peaked at 30,000 monthly users, with a 1,500-member Discord and a bot that posts live build data. Includes a real-time 3D character customizer (Three.js / R3F, GLTF morph targets + material swaps) with presets persisted in MongoDB.",
    short:
      "Full-stack companion app for Supercell's mo.co: build creator, item database, tier lists and leaderboards. It peaked at 30,000 monthly users and has a 1,500-member Discord.",
    tags: ["React", "TypeScript", "Node.js", "MongoDB", "Three.js", "R3F"],
    liveHref: "https://motrack.co",
    image: "/images/projects/motrack.webp",
    loop: motrackLoop,
    color: "#080828",
    files: [
      {
        name: "Refresh, and nothing changed",
        body: [
          "Leaderboards are cached in your browser with a timestamp. When you load the page, it checks that against the last update in the database and downloads again if they differ.",
          "For a while people refreshed and still saw old scores. I had the comparison wrong, so the stale copy kept winning. It took two fixes in June 2025.",
        ],
      },
      {
        name: "The blank white page",
        body: [
          "I set up prerendered pages so search engines could read the site. Real visitors got a white screen.",
          "I fixed it on August 9, 2025.",
        ],
      },
      {
        name: "Every icon, by hand",
        body: [
          "The item database has a picture for everything you can equip in mo.co. I replaced every one of them by hand.",
        ],
      },
    ],
  },
];

export interface SkillLogo {
  label: string;
  radius: number;
  yOffset: number;
}

export const SKILL_LOGOS: SkillLogo[] = [
  { label: "React",      radius: 3.00, yOffset:  0.42 },
  { label: "TypeScript", radius: 2.90, yOffset: -0.42 },
  { label: "Three.js",   radius: 3.00, yOffset:  0.42 },
  { label: "R3F",        radius: 2.90, yOffset: -0.42 },
  { label: "Python",     radius: 3.00, yOffset:  0.42 },
  { label: "FastAPI",    radius: 2.90, yOffset: -0.42 },
  { label: "GSAP",       radius: 3.00, yOffset:  0.42 },
  { label: "Blender",    radius: 2.90, yOffset: -0.42 },
  { label: "Figma",      radius: 3.00, yOffset:  0.42 },
  { label: "MongoDB",    radius: 2.90, yOffset: -0.42 },
  { label: "Docker",     radius: 3.00, yOffset:  0.42 },
  { label: "GLSL",       radius: 2.90, yOffset: -0.42 },
];
