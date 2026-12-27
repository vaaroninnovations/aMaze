import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { Save, FolderPlus, CheckCircle2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button.tsx";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.tsx";
import { Input } from "@/components/ui/input.tsx";
import { Label } from "@/components/ui/label.tsx";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select.tsx";
import { Textarea } from "@/components/ui/textarea.tsx";
import type { TrialInfo } from "@/lib/experiments/trial-info.ts";
import type { TrackSummary } from "@/lib/tracking/metrics.ts";
import { testMeasures } from "@/lib/tracking/test-measures.ts";
import { speedSeries, immobilityBouts } from "@/lib/tracking/analytics.ts";
import { getTemplate } from "@/lib/tracking/templates.ts";
import type { TemplateId } from "@/lib/tracking/types.ts";
import type { TrackingSession } from "../_hooks/use-tracking-session.ts";
import { fetchProjects, saveTrial } from "@/lib/tracking/data-api.ts";
import type { TrialRecord, ZoneRecord } from "@/lib/tracking/project-store.ts";
import type { ProjectItem } from "@/pages/dashboard/page.tsx";

type Props = {
  s: TrackingSession;
  summary: TrackSummary;
  info: TrialInfo;
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/** Dashboard test type for each tracking template. */
const PROJECT_TEMPLATES: Partial<Record<TemplateId, ProjectItem["templateId"]>> = {
  "open-field": "open_field",
  "barnes-maze": "barnes_maze",
  "elevated-plus": "elevated_plus",
  "y-maze": "y_maze",
  "novel-object": "nor",
};

export default function SaveTrialDialog({ s, summary, info, open, onOpenChange }: Props) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const paramProjectId = searchParams.get("projectId");

  const [projectsList, setProjectsList] = useState<ProjectItem[] | null>(null);
  const [listError, setListError] = useState<string | null>(null);
  const [selectedProjectId, setSelectedProjectId] = useState("");
  const [isCreatingNew, setIsCreatingNew] = useState(false);
  // Fixed for this dialog, so trying again after a lost connection can't store the trial twice.
  const [ids] = useState(() => ({
    project: `proj-${Date.now()}`,
    trial: `trial-${Date.now()}-${Math.random().toString(36).substring(2, 6)}`,
    createdAt: new Date().toISOString(),
  }));

  const loadList = useCallback(async () => {
    setListError(null);
    try {
      const list = await fetchProjects();
      setProjectsList(list);
      setSelectedProjectId(list.find((p) => p.id === paramProjectId)?.id ?? list[0]?.id ?? "");
      if (list.length === 0) setIsCreatingNew(true);
    } catch (err) {
      setListError(err instanceof Error ? err.message : "Your projects could not be loaded.");
    }
  }, [paramProjectId]);
  useEffect(() => void loadList(), [loadList]);

  const [newProjectName, setNewProjectName] = useState(info.experimentNo || "");

  const [animalNumber, setAnimalNumber] = useState(info.animalNo || "M-01");
  const [groupNumber, setGroupNumber] = useState(info.group || "Control");
  const [trialSession, setTrialSession] = useState("Trial 1");
  const [notes, setNotes] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  const handleSave = async () => {
    if (!s.arena) {
      toast.error("Please configure arena before saving trial");
      return;
    }

    setIsSaving(true);
    try {
      let project: ProjectItem;

      if (isCreatingNew) {
        project = {
          id: ids.project,
          name: newProjectName.trim() || `Experiment ${new Date().toLocaleDateString()}`,
          description: notes.trim() || "Automated tracking project session",
          templateId: PROJECT_TEMPLATES[s.templateId] ?? "custom",
          templateName: getTemplate(s.templateId).name,
          templateShort: getTemplate(s.templateId).short,
          templateColor: "bg-teal-500/15 text-teal-600 border-teal-500/30",
          investigator: info.investigator || "Not specified",
          institution: "",
          strain: "Not specified",
          trialCount: 1,
          subjectCount: 1,
          totalDuration: `${Math.round(summary.duration)}s`,
          lastModified: "Just now",
          createdAt: new Date().toISOString().split("T")[0],
          status: "completed",
          confidence: Number(summary.detectedPct.toFixed(1)),
          tags: ["Locomotion", "Automated Tracking"],
          metricsSummary: [],
        };
      } else {
        const found = projectsList?.find((p) => p.id === selectedProjectId);
        if (!found) {
          toast.error("Choose a project, or create a new one.");
          return;
        }
        project = { ...found, status: "completed" };
      }

      // Convert zones to ZoneRecords
      const zoneRecords: ZoneRecord[] = summary.zones.map((z) => ({
        id: z.id,
        name: z.name,
        color: z.color,
        entries: z.entries,
        timeSeconds: Number(z.time.toFixed(1)),
        dwellPercent: summary.duration > 0 ? Number(((z.time / summary.duration) * 100).toFixed(1)) : 0,
        firstEntryLatency: z.latency !== null ? Number(z.latency.toFixed(1)) : null,
        distanceCm: Number(z.distance.toFixed(1)),
      }));

      // Calculate speed series and bouts
      const series = speedSeries(s.track, s.pxPerCm, 3);
      const bouts = immobilityBouts(series, s.immobileSpeed, 1.0);
      const measures = testMeasures(s.templateId, { summary, zones: s.zones, track: s.track });

      const primaryMeasure = measures[0];

      const trialRecord: TrialRecord = {
        id: ids.trial,
        trialNumber: 1, // The database assigns the real number.
        projectId: project.id,
        projectName: project.name,
        animalNumber: animalNumber.trim() || "M-01",
        groupNumber: groupNumber.trim() || "Group A",
        strain: project.strain,
        mazeName: getTemplate(s.templateId).name,
        mazeId: s.templateId,
        templateId: s.templateId,
        createdAt: ids.createdAt,
        durationSeconds: Math.round(summary.duration),
        initialDuration: Math.round(summary.duration),
        experimentalSettings: {
          mazeName: getTemplate(s.templateId).name,
          mazeId: s.templateId,
          templateId: s.templateId,
          arena: s.arena,
          zones: s.zones.map((z) => ({ id: z.id, name: z.name, color: z.color, polygon: z.polygon })),
          settings: s.settings,
          immobileSpeed: s.immobileSpeed,
          contrastMode: s.settings.mode,
          videoSource: s.source?.kind || "video",
          uploadedFileName: s.source?.name || null,
          habituationDelay: s.isLive ? (s.liveTrial?.habituation ?? 0) : 0,
          ...(s.isLive && s.liveTrial?.cameraMoved ? { cameraMoved: true } : {}),
          scaleCmPerPx: 1 / s.pxPerCm,
          frame: s.dims,
          notes: notes.trim() || undefined,
        },
        metrics: {
          totalDistanceCm: Number(summary.totalDistance.toFixed(1)),
          totalDistanceM: Number((summary.totalDistance / 100).toFixed(2)),
          meanSpeedCmS: Number(summary.meanSpeed.toFixed(1)),
          maxSpeedCmS: Number(summary.maxSpeed.toFixed(1)),
          immobilitySeconds: Number(summary.immobileTime.toFixed(1)),
          immobilityPercent: summary.duration > 0 ? Number(((summary.immobileTime / summary.duration) * 100).toFixed(1)) : 0,
          mobileSeconds: Number(Math.max(0, summary.duration - summary.immobileTime).toFixed(1)),
          boutsCount: bouts.length,
          zoneEntriesTotal: summary.zones.reduce((acc, z) => acc + z.entries, 0),
          latencyToFirstZone: summary.zones.reduce<number | null>(
            (min, z) => (z.latency === null ? min : min === null ? z.latency : Math.min(min, z.latency)),
            null,
          ),
          primaryIndexLabel: primaryMeasure?.label || "Key Behavioral Index",
          primaryIndexValue: primaryMeasure && primaryMeasure.value !== null ? `${primaryMeasure.value.toFixed(primaryMeasure.digits)} ${primaryMeasure.unit}`.trim() : "N/A",
        },
        zoneStats: zoneRecords,
        trajectory: s.track
          .filter((p) => p.found)
          .map((p, i) => ({
            x: Number(p.x.toFixed(1)),
            y: Number(p.y.toFixed(1)),
            t: Number(p.t.toFixed(2)),
            // One speed per detected sample, in the same order.
            speed: Number((series[i]?.speed ?? 0).toFixed(1)),
          })),
        speedSeries: series.map((p) => ({
          t: Number(p.t.toFixed(2)),
          speed: Number(p.speed.toFixed(2)),
          isMoving: p.speed >= s.immobileSpeed,
        })),
        paradigmEndpoints: measures.map((m) => ({
          label: m.label,
          value: m.value,
          unit: m.unit,
          hint: m.hint,
        })),
      };

      project.metricsSummary = [
        { label: "Total Distance", value: (summary.totalDistance / 100).toFixed(1), unit: "m" },
        { label: trialRecord.metrics.primaryIndexLabel, value: trialRecord.metrics.primaryIndexValue, unit: "" },
        { label: "Mean Speed", value: `${trialRecord.metrics.meanSpeedCmS}`, unit: "cm/s" },
      ];
      await saveTrial(trialRecord, project);

      toast.success("Trial successfully saved to project!", {
        description: `Trial recorded under ${project.name}`,
      });

      onOpenChange(false);
      navigate(`/project/${encodeURIComponent(project.id)}`);
    } catch (err) {
      console.error(err);
      toast.error("Trial was not saved", {
        description: `${err instanceof Error ? err.message : "Please try again."} Keep this page open: the trial is still here.`,
        duration: 15000,
      });
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-lg font-semibold text-[#212e48] dark:text-[#eff5ff]">
            <CheckCircle2 className="size-5 text-[#2a5ed3] dark:text-[#6ab4ff]" />
            Save Trial to Project
          </DialogTitle>
          <DialogDescription className="text-xs text-[#576680] dark:text-[#95a3bd]">
            Save full behavioral endpoints, 2D trajectory track, velocity timeline, and zones under your research project.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3.5 py-2 text-sm">
          {/* Target Project */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-medium text-foreground">Target Project</Label>
              <button
                type="button"
                onClick={() => setIsCreatingNew(!isCreatingNew)}
                className="text-[11px] font-semibold text-[#2a5ed3] hover:underline dark:text-[#6ab4ff]"
              >
                {isCreatingNew ? "Select existing project" : "+ Create new project"}
              </button>
            </div>
            {isCreatingNew ? (
              <Input
                placeholder="Enter new project name (e.g. Chronic Stress Locomotion)"
                value={newProjectName}
                onChange={(e) => setNewProjectName(e.target.value)}
                className="h-8.5 text-xs"
              />
            ) : listError ? (
              <p role="alert" className="text-xs text-destructive">
                {listError}{" "}
                <button type="button" onClick={() => void loadList()} className="font-semibold underline">
                  Try again
                </button>
              </p>
            ) : (
              <Select value={selectedProjectId} onValueChange={setSelectedProjectId}>
                <SelectTrigger className="h-8.5 text-xs">
                  <SelectValue placeholder={projectsList ? "Choose project" : "Loading projects..."} />
                </SelectTrigger>
                <SelectContent>
                  {(projectsList ?? []).map((p) => (
                    <SelectItem key={p.id} value={p.id} className="text-xs">
                      {p.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
          </div>

          {/* Animal Number & Group ID */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1">
              <Label htmlFor="save-animal-no" className="text-xs font-medium text-foreground">
                Animal ID / No.
              </Label>
              <Input
                id="save-animal-no"
                placeholder="M-01"
                value={animalNumber}
                onChange={(e) => setAnimalNumber(e.target.value)}
                className="h-8.5 font-mono text-xs"
              />
            </div>
            <div className="space-y-1">
              <Label htmlFor="save-group-no" className="text-xs font-medium text-foreground">
                Cohort / Group ID
              </Label>
              <Input
                id="save-group-no"
                placeholder="Control"
                value={groupNumber}
                onChange={(e) => setGroupNumber(e.target.value)}
                className="h-8.5 text-xs"
              />
            </div>
          </div>

          {/* Trial / Session Name */}
          <div className="space-y-1">
            <Label htmlFor="save-session" className="text-xs font-medium text-foreground">
              Trial / Session Name
            </Label>
            <Input
              id="save-session"
              placeholder="Trial 1 (Baseline)"
              value={trialSession}
              onChange={(e) => setTrialSession(e.target.value)}
              className="h-8.5 text-xs"
            />
          </div>

          {/* Notes */}
          <div className="space-y-1">
            <Label htmlFor="save-notes" className="text-xs font-medium text-foreground">
              Notes (Optional)
            </Label>
            <Textarea
              id="save-notes"
              placeholder="Experimental observations, lighting conditions, or behavior notes..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              className="h-16 text-xs resize-none"
            />
          </div>

          {/* Summary Preview */}
          <div className="rounded-lg border border-[#cdd8ea] bg-[#f8fbfa] p-2.5 dark:border-white/[0.08] dark:bg-white/[0.02]">
            <p className="text-[11px] font-semibold text-muted-foreground uppercase tracking-wider">Metrics Snapshot</p>
            <div className="mt-1.5 grid grid-cols-3 gap-2 font-mono text-xs">
              <div>
                <span className="text-[10px] text-muted-foreground block">Distance</span>
                <span className="font-bold text-foreground">{(summary.totalDistance / 100).toFixed(2)} m</span>
              </div>
              <div>
                <span className="text-[10px] text-muted-foreground block">Mean Speed</span>
                <span className="font-bold text-foreground">{summary.meanSpeed.toFixed(1)} cm/s</span>
              </div>
              <div>
                <span className="text-[10px] text-muted-foreground block">Immobile</span>
                <span className="font-bold text-foreground">{summary.immobileTime.toFixed(1)} s</span>
              </div>
            </div>
          </div>
        </div>

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onOpenChange(false)}
            disabled={isSaving}
            className="text-xs"
          >
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            onClick={() => void handleSave()}
            disabled={isSaving || (!isCreatingNew && !selectedProjectId)}
            className="bg-[#2a5ed3] hover:bg-[#236ff0] text-white text-xs font-semibold gap-1.5 dark:bg-[#6ab4ff] dark:text-[#0a1222] dark:hover:bg-[#52a7ff]"
          >
            <Save className="size-3.5" />
            {isSaving ? "Saving..." : "Save & Open Project Details"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
