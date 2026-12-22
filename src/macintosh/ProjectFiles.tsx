import { useEffect, useState } from "react";
import { track } from "../analytics";
import { ProjectLinks } from "../portfolio/ProjectTheater";
import type { PxRect } from "./MacintoshScene";
import { JitterDemo } from "./JitterDemo";
import type { MacProject, ProjectFile } from "./projects";
import "./projectFiles.css";

function FileBody({ file }: { file: ProjectFile }) {
  return (
    <>
      {file.body.map((p) => (
        <p key={p}>{p}</p>
      ))}
      {file.demo === "jitter" && <JitterDemo />}
    </>
  );
}

export function ProjectFileList({ project }: { project: MacProject }) {
  return (
    <div className="pf-list">
      {project.files.map((f) => (
        <details
          key={f.name}
          onToggle={(e) => {
            if (e.currentTarget.open) track("project_file", { project: project.title, file: f.name });
          }}
        >
          <summary>{f.name}</summary>
          <div className="pf-body">
            <FileBody file={f} />
          </div>
        </details>
      ))}
    </div>
  );
}

export function CrtProject({
  project,
  rect,
  paused,
}: {
  project: MacProject;
  rect: PxRect;
  paused: boolean;
}) {
  const [index, setIndex] = useState(0);
  const count = project.files.length + 1;
  const file = index > 0 ? project.files[index - 1]! : null;

  const open = (i: number) => {
    setIndex(i);
    if (i > 0) track("project_file", { project: project.title, file: project.files[i - 1]!.name });
  };

  useEffect(() => {
    if (paused) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const d = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
      if (!d) return;
      e.preventDefault();
      open((index + d + count) % count);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  return (
    <div
      className="crt-project"
      style={{
        left: rect.x,
        top: rect.y,
        width: rect.w,
        height: rect.h,
        fontSize: `${(rect.h / 442) * 15}px`,
      }}
    >
      <nav className="crt-files" aria-label={`${project.title} files`}>
        {["Overview", ...project.files.map((f) => f.name)].map((name, i) => (
          <button key={name} type="button" aria-current={i === index} onClick={() => open(i)}>
            {name}
          </button>
        ))}
      </nav>
      <article className="crt-page" aria-live="polite" key={index}>
        {file ? (
          <>
            <h3>{file.name}</h3>
            <FileBody file={file} />
          </>
        ) : (
          <>
            <h3>{project.title}</h3>
            <p className="crt-meta">{project.meta}</p>
            <p>{project.blurb}</p>
            <div className="crt-links">
              <ProjectLinks p={project} className="crt-link" />
            </div>
          </>
        )}
      </article>
    </div>
  );
}
