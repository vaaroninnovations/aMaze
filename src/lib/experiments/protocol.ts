import { getTemplate, TEMPLATES } from "@/lib/tracking/templates.ts";
import type { TemplateId } from "@/lib/tracking/types.ts";

export type Species = "Mouse" | "Rat";

/** What was chosen on the setup page, carried to the tracking page in its address. */
export type Protocol = {
  templateId: TemplateId | null;
  species: Species | null;
  /** Real width of the whole apparatus, which sets the scale of every distance and speed. */
  widthCm: number | null;
  durationSeconds: number | null;
  /** Live trials only: wait between pressing start and the first sample. */
  habituationSeconds: number;
};

/** Tracking template and overall width of each apparatus on the setup page (standard dimensions listed there). */
const SETUP_MAZES: Record<string, { templateId: TemplateId; widthCm: Record<Species, number> }> = {
  epm: { templateId: "elevated-plus", widthCm: { Mouse: 65, Rat: 110 } }, // two arms + center
  y_maze: { templateId: "y-maze", widthCm: { Mouse: 73, Rat: 106 } }, // twice the reach from the center to an arm's end
  water_maze: { templateId: "water-maze", widthCm: { Mouse: 120, Rat: 180 } },
  barnes_maze: { templateId: "barnes-maze", widthCm: { Mouse: 92, Rat: 122 } },
  zero_maze: { templateId: "zero-maze", widthCm: { Mouse: 46, Rat: 105 } },
  radial_arm: { templateId: "radial-arm", widthCm: { Mouse: 90, Rat: 155 } }, // two arms + hub
  open_field: { templateId: "open-field", widthCm: { Mouse: 45, Rat: 100 } },
  three_zone: { templateId: "three-chamber", widthCm: { Mouse: 60, Rat: 120 } },
};

/** Apparatus on the setup page for each project test type. */
const PROJECT_MAZES: Record<string, string> = {
  open_field: "open_field",
  elevated_plus: "epm",
  y_maze: "y_maze",
  barnes_maze: "barnes_maze",
  nor: "open_field",
};

export const mazeWidthCm = (mazeId: string, species: Species): number | null => SETUP_MAZES[mazeId]?.widthCm[species] ?? null;

export const mazeForProject = (projectTemplate: string | null): string | null =>
  projectTemplate ? (PROJECT_MAZES[projectTemplate] ?? null) : null;

/** Finds the tracking template for a maze name from the setup page, a project or an older link. */
export function resolveTemplate(name: string | null): TemplateId | null {
  if (!name) return null;
  if (SETUP_MAZES[name]) return SETUP_MAZES[name].templateId;
  const id = name.toLowerCase().replace(/_/g, "-");
  const exact = TEMPLATES.find((t) => t.id === id);
  if (exact) return exact.id;
  if (id === "epm") return "elevated-plus";
  if (id === "nor") return "novel-object";
  return null;
}

/** Address of the tracking page for a finished setup. */
export function trackingUrl(p: {
  projectId: string | null;
  mazeId: string;
  /** The project's own test type; a novel-object project uses the open field box but keeps its own zones. */
  projectTemplate: string | null;
  species: Species;
  durationSeconds: number;
  habituationSeconds: number;
}): string {
  const q = new URLSearchParams();
  if (p.projectId) q.set("projectId", p.projectId);
  q.set("maze", p.mazeId);
  if (p.projectTemplate === "nor" && p.mazeId === PROJECT_MAZES.nor) q.set("template", "nor");
  q.set("species", p.species);
  q.set("duration", String(p.durationSeconds));
  q.set("habituation", String(p.habituationSeconds));
  return `/experiment/run?${q}`;
}

function seconds(raw: string | null, min: number, max: number): number | null {
  const n = Number(raw);
  return raw !== null && raw !== "" && Number.isFinite(n) && n >= min && n <= max ? Math.round(n) : null;
}

export function readProtocol(q: URLSearchParams): Protocol {
  const maze = q.get("maze");
  const s = q.get("species")?.toLowerCase();
  const species: Species | null = s === "mouse" ? "Mouse" : s === "rat" ? "Rat" : null;
  return {
    templateId: resolveTemplate(q.get("template")) ?? resolveTemplate(maze),
    species,
    widthCm: maze && species ? mazeWidthCm(maze, species) : null,
    durationSeconds: seconds(q.get("duration"), 1, 24 * 3600),
    habituationSeconds: seconds(q.get("habituation"), 0, 3600) ?? 0,
  };
}

export function formatSeconds(total: number): string {
  return `${Math.floor(total / 60)}:${String(Math.round(total % 60)).padStart(2, "0")}`;
}

/** One-line summary, e.g. "Elevated plus maze · Rat · 110 cm wide · 5:00 trial · 5 s habituation". */
export function describeProtocol(p: Protocol): string | null {
  const parts = [
    p.templateId && getTemplate(p.templateId).name,
    p.species,
    p.widthCm && `${p.widthCm} cm wide`,
    p.durationSeconds && `${formatSeconds(p.durationSeconds)} trial`,
    p.habituationSeconds > 0 && `${p.habituationSeconds} s habituation`,
  ].filter(Boolean);
  return p.templateId || p.durationSeconds ? parts.join(" · ") : null;
}
