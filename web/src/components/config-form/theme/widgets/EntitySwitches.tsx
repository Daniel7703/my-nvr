// Shared switch list for selecting entities such as object labels or zones.
import { useCallback, useMemo, useState } from "react";
import { Switch } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";
import { LuChevronDown, LuChevronRight } from "react-icons/lu";
import { cn } from "@/lib/utils";

export type EntitySwitchesProps = {
  /** Prefix for switch ids, usually the RJSF field id. */
  id: string;
  /** Entities that can be selected. */
  entities: string[];
  /** Currently selected entities. */
  selected: string[];
  /** Called with the full selection whenever a switch toggles. */
  onChange: (selected: string[]) => void;
  /** Human readable name for an entity, defaults to the raw value. */
  getDisplayLabel?: (entity: string) => string;
  /** Text shown on the collapsible trigger. */
  summary: string;
  /** Text shown when there are no entities and custom entries are disabled. */
  emptyMessage: string;
  /** Placeholder for the search input. */
  searchPlaceholder: string;
  /** Placeholder for the custom entry input. */
  addCustomPlaceholder?: string;
  /** Optional class name for the list container. */
  listClassName?: string;
  /** Enable search input to filter the list. */
  enableSearch?: boolean;
  /** Allow users to add custom entries not in the predefined list. */
  allowCustomEntries?: boolean;
  disabled?: boolean;
  readonly?: boolean;
};

function defaultDisplayLabel(entity: string): string {
  return entity;
}

/**
 * Collapsible list of switches shared by the object, audio, review, and flow
 * counting settings. This component is presentation only: callers own the
 * entity options, translations, and persisted selection.
 */
export function EntitySwitches({
  id,
  entities,
  selected,
  onChange,
  getDisplayLabel = defaultDisplayLabel,
  summary,
  emptyMessage,
  searchPlaceholder,
  addCustomPlaceholder,
  listClassName,
  enableSearch = false,
  allowCustomEntries = false,
  disabled = false,
  readonly = false,
}: EntitySwitchesProps) {
  const [isOpen, setIsOpen] = useState(selected.length > 0);
  const [searchTerm, setSearchTerm] = useState("");
  const [customEntries, setCustomEntries] = useState<string[]>([]);
  const [customInput, setCustomInput] = useState("");

  const allEntities = useMemo(() => {
    if (customEntries.length === 0) {
      return entities;
    }
    return [...new Set([...entities, ...customEntries])].sort();
  }, [entities, customEntries]);

  const filteredEntities = useMemo(() => {
    if (!enableSearch || !searchTerm.trim()) {
      return allEntities;
    }
    const term = searchTerm.toLowerCase();
    return allEntities.filter((entity) =>
      getDisplayLabel(entity).toLowerCase().includes(term),
    );
  }, [allEntities, searchTerm, enableSearch, getDisplayLabel]);

  const addCustomEntry = useCallback(() => {
    const trimmed = customInput.trim().toLowerCase();
    if (!trimmed || allEntities.includes(trimmed)) {
      setCustomInput("");
      return;
    }
    setCustomEntries((prev) => [...prev, trimmed]);
    onChange([...selected, trimmed]);
    setCustomInput("");
  }, [customInput, allEntities, selected, onChange]);

  const toggleEntity = (entity: string, enabled: boolean) => {
    if (enabled) {
      onChange([...selected, entity]);
    } else {
      onChange(selected.filter((item) => item !== entity));
    }
  };

  return (
    <Collapsible open={isOpen} onOpenChange={setIsOpen}>
      <div className="space-y-2">
        <CollapsibleTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            className="w-full justify-start gap-2 pl-0"
            disabled={disabled || readonly}
          >
            {isOpen ? (
              <LuChevronDown className="h-4 w-4" />
            ) : (
              <LuChevronRight className="h-4 w-4" />
            )}
            {summary}
          </Button>
        </CollapsibleTrigger>

        <CollapsibleContent className="rounded-lg border border-input bg-secondary pb-1 pr-0 pt-2 md:max-w-md">
          {allEntities.length === 0 && !allowCustomEntries ? (
            <div className="text-sm text-muted-foreground">{emptyMessage}</div>
          ) : (
            <>
              {enableSearch && (
                <div className="mr-2">
                  <Input
                    type="text"
                    placeholder={searchPlaceholder}
                    value={searchTerm}
                    onChange={(e) => setSearchTerm(e.target.value)}
                    className="mb-2"
                  />
                </div>
              )}
              <div className={cn("grid gap-2", listClassName)}>
                {filteredEntities.map((entity) => {
                  const checked = selected.includes(entity);
                  return (
                    <div
                      key={entity}
                      className="flex items-center justify-between rounded-md px-3 py-0"
                    >
                      <label htmlFor={`${id}-${entity}`} className="text-sm">
                        {getDisplayLabel(entity)}
                      </label>
                      <Switch
                        id={`${id}-${entity}`}
                        checked={checked}
                        disabled={disabled || readonly}
                        onCheckedChange={(value) =>
                          toggleEntity(entity, !!value)
                        }
                      />
                    </div>
                  );
                })}
              </div>
              {allowCustomEntries && !disabled && !readonly && (
                <div className="mx-2 mt-2 pb-1">
                  <Input
                    type="text"
                    placeholder={addCustomPlaceholder}
                    value={customInput}
                    onChange={(e) => setCustomInput(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") {
                        e.preventDefault();
                        addCustomEntry();
                      }
                    }}
                    onBlur={addCustomEntry}
                  />
                </div>
              )}
            </>
          )}
        </CollapsibleContent>
      </div>
    </Collapsible>
  );
}
