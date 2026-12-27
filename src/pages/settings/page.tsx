import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import AppHeader from "@/components/app-header.tsx";
import SliderRow from "@/components/tracking/slider-row.tsx";
import { Button } from "@/components/ui/button.tsx";
import { Label } from "@/components/ui/label.tsx";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select.tsx";
import { Switch } from "@/components/ui/switch.tsx";
import { DEFAULT_PREFERENCES, FPS_OPTIONS, loadPreferences, MAX_LIVE_FPS, savePreferences } from "@/lib/preferences.ts";

/** Defaults for new tracking sessions. Each one can still be changed for a single trial while tracking. */
export default function SettingsPage() {
  const [prefs, setPrefs] = useState(loadPreferences);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (savePreferences(prefs)) toast.success("Settings saved", { description: "They apply to the next tracking session you start." });
    else toast.error("Settings were not saved", { description: "Your browser is blocking storage for this site." });
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <AppHeader />
      <main className="mx-auto max-w-xl px-4 py-10">
        <h1 className="text-2xl font-semibold tracking-tight">Settings</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Defaults for new tracking sessions, kept in this browser. Trials you have already saved do not change.
        </p>
        <form onSubmit={onSubmit} className="mt-6 space-y-6 rounded-xl border bg-card p-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <Label htmlFor="auto-arena">Find the arena automatically</Label>
              <p className="mt-1 text-xs text-muted-foreground">When off, you place the outline yourself. The Auto-detect button still works.</p>
            </div>
            <Switch id="auto-arena" checked={prefs.autoArena} onCheckedChange={(autoArena) => setPrefs((p) => ({ ...p, autoArena }))} />
          </div>
          <div className="space-y-1.5">
            <SliderRow
              label="Immobility speed"
              value={prefs.immobileSpeed}
              min={0.5}
              max={10}
              step={0.5}
              format={(v) => `${v} cm/s`}
              onChange={(immobileSpeed) => setPrefs((p) => ({ ...p, immobileSpeed }))}
            />
            <p className="text-xs text-muted-foreground">
              Below this speed the animal counts as immobile. Use the same value for every trial you want to compare.
            </p>
          </div>
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-4">
              <Label>Sampling rate</Label>
              <Select value={String(prefs.fps)} onValueChange={(v) => setPrefs((p) => ({ ...p, fps: Number(v) }))}>
                <SelectTrigger size="sm" aria-label="Sampling rate" className="w-36 cursor-pointer">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {FPS_OPTIONS.map((n) => (
                    <SelectItem key={n} value={String(n)} className="cursor-pointer">
                      {n} fps
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <p className="text-xs text-muted-foreground">Higher rates take longer to analyze. Live tracking uses at most {MAX_LIVE_FPS} fps.</p>
          </div>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="outline" size="sm" onClick={() => setPrefs(DEFAULT_PREFERENCES)}>
              Restore defaults
            </Button>
            <Button type="submit" size="sm">
              Save settings
            </Button>
          </div>
        </form>
      </main>
    </div>
  );
}
