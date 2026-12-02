import { useCallback, useEffect, useState } from "react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { registerCategories, type CategoryGroup, type EventCategory } from "@/lib/events";
import { DENIED_MESSAGE } from "@/lib/custom-events";

type Row = {
  id: string;
  label: string;
  color: string;
  text_theme: string;
  category_group: string | null;
};

const GROUPS: CategoryGroup[] = ["live", "travel", "marketing", "ops"];
const toGroup = (value: string | null): CategoryGroup =>
  GROUPS.includes(value as CategoryGroup) ? (value as CategoryGroup) : "live";

/** Slug used as the stable category id for a team-defined event type. */
export const slugForLabel = (label: string) =>
  `custom-${label.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;

/** Pick readable text for a background colour (YIQ contrast). */
export function textThemeFor(hex: string): "light" | "dark" {
  const v = hex.replace("#", "");
  const n = v.length === 3 ? v.split("").map((c) => c + c).join("") : v;
  const r = parseInt(n.slice(0, 2), 16);
  const g = parseInt(n.slice(2, 4), 16);
  const b = parseInt(n.slice(4, 6), 16);
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? "dark" : "light";
}

/** Team-defined event types, merged into the shared category registry. */
export function useEventCategories(canEdit: boolean) {
  const [version, setVersion] = useState(0);

  const refresh = useCallback(async () => {
    const { data } = await supabase
      .from("event_categories")
      .select("id,label,color,text_theme,category_group");
    if (!data) return;
    registerCategories(
      (data as Row[]).map((r) => ({
        id: r.id,
        label: r.label,
        color: r.color,
        text: r.text_theme === "dark" ? "dark" : "light",
        group: toGroup(r.category_group),
      })),
    );
    setVersion((v) => v + 1);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const addCategory = useCallback(
    async (label: string, color: string, group: CategoryGroup = "live") => {
      if (!canEdit) {
        toast.error(DENIED_MESSAGE);
        return false;
      }
      const category: EventCategory = {
        id: slugForLabel(label),
        label: label.trim(),
        color,
        text: textThemeFor(color),
        group,
      };
      registerCategories([category]);
      setVersion((v) => v + 1);
      const { error } = await supabase.from("event_categories").upsert({
        id: category.id,
        label: category.label,
        color: category.color,
        text_theme: category.text,
        category_group: group,
      });
      if (error) {
        toast.error(DENIED_MESSAGE);
        return false;
      }
      toast.success(`Added event type “${category.label}”`);
      return true;
    },
    [canEdit],
  );

  return { categoriesVersion: version, addCategory, refreshCategories: refresh };
}
