import type { AcpAgentPreferences, AcpAgentStatus, AcpConfigOption, AcpConfigValue, AcpModeOption, AcpSession } from "@/lib/acp";

export type ModelControl =
  | { kind: "config"; option: AcpConfigOption }
  | { kind: "legacy"; models: { modelId: string; name: string }[]; current: string | null };
export type ModeControl =
  | { kind: "config"; option: AcpConfigOption }
  | { kind: "legacy"; modes: AcpModeOption[]; current: string | null };

export interface ControlGroups {
  model: ModelControl | null;
  modelConfig: AcpConfigOption[];
  effort: AcpConfigOption | null;
  mode: ModeControl | null;
  more: AcpConfigOption[];
}

/** The agent's options by category, never by id (effort is `effort` for Claude and `reasoning_effort` for Codex). */
export function groupControls(controls: AcpSession["controls"]): ControlGroups {
  const options = (controls.options ?? []).filter((option) => option.kind.type !== "unsupported");
  const groups: ControlGroups = { model: null, modelConfig: [], effort: null, mode: null, more: [] };
  for (const option of options) placeOption(groups, option);
  if (!groups.model && controls.models.length > 0) {
    groups.model = { kind: "legacy", models: controls.models, current: controls.modelId };
  }
  if (!groups.mode && (controls.modes?.length ?? 0) > 0) {
    groups.mode = { kind: "legacy", modes: controls.modes ?? [], current: controls.modeId ?? null };
  }
  if (groups.mode && repeatsEffort(groups.mode, groups.effort)) groups.mode = null;
  return groups;
}

function placeOption(groups: ControlGroups, option: AcpConfigOption) {
  if (option.category === "model" && option.kind.type === "select" && !groups.model) {
    groups.model = { kind: "config", option };
  } else if (option.category === "model_config") {
    groups.modelConfig.push(option);
  } else if (option.category === "thought_level" && !groups.effort) {
    groups.effort = option;
  } else if (option.category === "mode" && option.kind.type === "select" && !groups.mode) {
    groups.mode = { kind: "config", option };
  } else {
    groups.more.push(option);
  }
}

function repeatsEffort(mode: ModeControl, effort: AcpConfigOption | null): boolean {
  if (effort?.kind.type !== "select") return false;
  const levels = effort.kind.options;
  const choices = modeChoices(mode);
  return choices.length > 0
    && choices.every((choice) => levels.some((level) => level.value === choice.id || level.name === choice.name));
}

export function currentName(option: AcpConfigOption): string | null {
  if (option.kind.type === "select") {
    const current = option.kind.currentValue;
    if (current === null) return null;
    return option.kind.options.find((choice) => choice.value === current)?.name ?? current;
  }
  if (option.kind.type === "boolean") return option.kind.currentValue ? option.name : null;
  return null;
}

export interface ModelChoice {
  id: string;
  name: string;
  group: string | null;
  blocked: boolean;
}

export function modelChoices(model: ModelControl | null): ModelChoice[] {
  if (model?.kind === "config" && model.option.kind.type === "select") {
    return model.option.kind.options.map((choice) => ({
      id: choice.value,
      name: choice.name,
      group: choice.group,
      blocked: choice.blocked,
    }));
  }
  if (model?.kind === "legacy") {
    return model.models.map((entry) => ({ id: entry.modelId, name: entry.name, group: null, blocked: false }));
  }
  return [];
}

export function currentModelId(model: ModelControl | null): string | null {
  if (model?.kind === "config" && model.option.kind.type === "select") return model.option.kind.currentValue;
  return model?.kind === "legacy" ? model.current : null;
}

export function groupHeadings(choices: readonly Pick<ModelChoice, "group">[]): (string | null)[] {
  let lastGroup: string | null = null;
  return choices.map((choice) => {
    const heading = choice.group && choice.group !== lastGroup ? choice.group : null;
    lastGroup = choice.group ?? lastGroup;
    return heading;
  });
}

export function entryChoiceId(choices: readonly ModelChoice[], current: string | null): string | undefined {
  const entry = choices.find((choice) => choice.id === current && !choice.blocked)
    ?? choices.find((choice) => !choice.blocked);
  return entry?.id;
}

export interface ModeChoice {
  id: string;
  name: string;
  blocked: boolean;
}

export function modeChoices(mode: ModeControl): ModeChoice[] {
  if (mode.kind === "legacy") return mode.modes;
  if (mode.option.kind.type !== "select") return [];
  return mode.option.kind.options.map((choice) => ({ id: choice.value, name: choice.name, blocked: choice.blocked }));
}

export function currentModeId(mode: ModeControl): string | null {
  if (mode.kind === "legacy") return mode.current;
  return mode.option.kind.type === "select" ? mode.option.kind.currentValue : null;
}

export function isFullAccessMode(id: string | null): boolean {
  return id === "agent-full-access" || id === "full-access";
}

export function listboxFocusTarget(labels: readonly (string | null)[], active: number, key: string): number | null {
  const enabled = labels.flatMap((label, index) => (label === null ? [] : [index]));
  if (enabled.length === 0) return null;
  const position = enabled.indexOf(active);
  switch (key) {
    case "ArrowDown":
      return enabled[position < 0 ? 0 : Math.min(enabled.length - 1, position + 1)];
    case "ArrowUp":
      return enabled[position < 0 ? enabled.length - 1 : Math.max(0, position - 1)];
    case "Home":
      return enabled[0];
    case "End":
      return enabled.at(-1) ?? null;
  }
  if (key.length !== 1 || key === " ") return null;
  const typed = key.toLowerCase();
  const start = position < 0 ? 0 : position + 1;
  for (let step = 0; step < enabled.length; step++) {
    const index = enabled[(start + step) % enabled.length];
    if (labels[index]?.toLowerCase().startsWith(typed)) return index;
  }
  return null;
}

export interface AcpPreSessionSelection {
  modelId?: string | null;
  modeId?: string | null;
  configValues?: Record<string, AcpConfigValue>;
}

export type PreSessionControlAction =
  | { kind: "model"; modelId: string }
  | { kind: "mode"; modeId: string }
  | { kind: "config"; configId: string; value: AcpConfigValue };

export function hasPreSessionSelection(selection: AcpPreSessionSelection | null | undefined): boolean {
  if (!selection) return false;
  if (selection.modelId) return true;
  if (selection.modeId) return true;
  return Boolean(selection.configValues && Object.keys(selection.configValues).length > 0);
}

export function savedControlsForAgent(
  sessions: Readonly<Record<string, AcpSession>>,
  projectId: string,
  agentId: string | null,
): AcpSession["controls"] | undefined {
  if (!agentId) return undefined;
  let sameProject: AcpSession | undefined;
  let anyProject: AcpSession | undefined;
  for (const candidate of Object.values(sessions)) {
    if (candidate.agentId !== agentId || candidate.taskId || candidate.parentSessionId) continue;
    const hasControls =
      candidate.controls.models.length > 0
      || (candidate.controls.options?.length ?? 0) > 0
      || (candidate.controls.modes?.length ?? 0) > 0
      || candidate.controls.modelId !== null;
    if (!hasControls) continue;
    if (candidate.projectId === projectId) {
      if (!sameProject || candidate.updatedAt > sameProject.updatedAt) sameProject = candidate;
    } else if (!anyProject || candidate.updatedAt > anyProject.updatedAt) {
      anyProject = candidate;
    }
  }
  return (sameProject ?? anyProject)?.controls;
}

function cloneOption(option: AcpConfigOption): AcpConfigOption {
  if (option.kind.type === "select") {
    return {
      ...option,
      kind: {
        type: "select",
        currentValue: option.kind.currentValue,
        options: option.kind.options.map((choice) => ({ ...choice })),
      },
    };
  }
  if (option.kind.type === "boolean") {
    return { ...option, kind: { type: "boolean", currentValue: option.kind.currentValue } };
  }
  return { ...option, kind: { ...option.kind } };
}

function cloneControls(controls: AcpSession["controls"] | undefined): AcpSession["controls"] {
  if (!controls) {
    return { models: [], modelId: null, modelConfigId: null, options: [], modes: [], modeId: null };
  }
  return {
    models: controls.models.map((model) => ({ ...model })),
    modelId: controls.modelId,
    modelConfigId: controls.modelConfigId,
    options: (controls.options ?? []).map(cloneOption),
    modes: (controls.modes ?? []).map((mode) => ({ ...mode })),
    modeId: controls.modeId ?? null,
    legacyModels: controls.legacyModels,
  };
}

function applySelectValue(option: AcpConfigOption, value: string): boolean {
  if (option.kind.type !== "select") return false;
  if (!option.kind.options.some((choice) => choice.value === value && !choice.blocked)) return false;
  option.kind.currentValue = value;
  return true;
}

function setControlsModel(controls: AcpSession["controls"], modelId: string): boolean {
  const modelOption = controls.options?.find(
    (option) => option.category === "model" && option.kind.type === "select",
  );
  if (modelOption && applySelectValue(modelOption, modelId)) {
    controls.modelId = modelId;
    return true;
  }
  if (controls.models.some((model) => model.modelId === modelId)) {
    controls.modelId = modelId;
    return true;
  }
  return false;
}

export function resolvePreSessionControls({
  agent,
  savedControls,
  preferences,
  pending,
}: Readonly<{
  agent: AcpAgentStatus | undefined;
  savedControls?: AcpSession["controls"];
  preferences?: AcpAgentPreferences | null;
  pending?: AcpPreSessionSelection | null;
}>): AcpSession["controls"] {
  const controls = cloneControls(savedControls);
  const runtimeModels = agent?.runtime?.models;

  if (runtimeModels && runtimeModels.length > 0) {
    if (controls.models.length === 0) {
      controls.models = runtimeModels.map((model) => ({ ...model }));
    } else {
      const known = new Set(controls.models.map((model) => model.modelId));
      for (const model of runtimeModels) {
        if (!known.has(model.modelId)) controls.models.push({ ...model });
      }
    }
  }

  if (preferences?.model?.value) {
    setControlsModel(controls, preferences.model.value);
  }
  if (preferences?.effort?.value) {
    const effortOption = controls.options?.find(
      (option) => option.category === "thought_level" && option.kind.type === "select",
    );
    if (effortOption) applySelectValue(effortOption, preferences.effort.value);
  }
  const initialGroups = groupControls(controls);
  const mode = initialGroups.mode;
  if (mode) {
    // History supplies choices. Only a project grant can preselect Full access.
    const offered = modeChoices(mode);
    const saved = currentModeId(mode);
    const preferred = offered.find((choice) => choice.id === preferences?.mode?.value
      && (!choice.blocked || isFullAccessMode(choice.id)));
    const requested = offered.find((choice) => choice.id === pending?.modeId && !choice.blocked);
    const selected = requested?.id ?? preferred?.id ?? (isFullAccessMode(saved) ? null : saved);
    if (mode.kind === "config" && mode.option.kind.type === "select") mode.option.kind.currentValue = selected;
    controls.modeId = selected;
  }

  // Ensure a valid default model is selected when choices exist and none is active.
  const choices = modelChoices(initialGroups.model);
  const activeModel = currentModelId(initialGroups.model);
  if (choices.length > 0 && (!activeModel || !choices.some((choice) => choice.id === activeModel && !choice.blocked))) {
    const fallback = entryChoiceId(choices, activeModel);
    if (fallback) setControlsModel(controls, fallback);
  }

  if (pending?.configValues) {
    for (const [configId, value] of Object.entries(pending.configValues)) {
      const option = controls.options?.find((candidate) => candidate.id === configId);
      if (!option) continue;
      if (option.kind.type === "boolean" && typeof value === "object" && value.type === "boolean") {
        option.kind.currentValue = value.value;
      } else if (option.kind.type === "select" && typeof value === "string") {
        if (applySelectValue(option, value)) {
          if (option.category === "model") controls.modelId = value;
          if (option.category === "mode") controls.modeId = value;
        }
      }
    }
  }
  if (pending?.modelId) {
    setControlsModel(controls, pending.modelId);
  }

  return controls;
}

export function planPreSessionActions(
  liveControls: AcpSession["controls"],
  pending: AcpPreSessionSelection | null | undefined,
): PreSessionControlAction[] {
  if (!hasPreSessionSelection(pending) || !pending) return [];
  const groups = groupControls(liveControls);
  const actions: PreSessionControlAction[] = [];
  const handledConfigIds = new Set<string>();

  const modelOptionId = groups.model?.kind === "config" ? groups.model.option.id : null;
  const rawModelFromConfig = modelOptionId ? pending.configValues?.[modelOptionId] : undefined;
  const wantedModel =
    pending.modelId
    ?? (typeof rawModelFromConfig === "string" ? rawModelFromConfig : null);

  if (modelOptionId) handledConfigIds.add(modelOptionId);
  if (wantedModel && wantedModel !== currentModelId(groups.model)) {
    if (groups.model?.kind === "config" && groups.model.option.kind.type === "select") {
      const valid = groups.model.option.kind.options.some(
        (choice) => choice.value === wantedModel && !choice.blocked,
      );
      if (valid) actions.push({ kind: "config", configId: groups.model.option.id, value: wantedModel });
    } else if (
      groups.model?.kind === "legacy"
      && groups.model.models.some((model) => model.modelId === wantedModel)
    ) {
      actions.push({ kind: "model", modelId: wantedModel });
    }
  }

  const modeOptionId = groups.mode?.kind === "config" ? groups.mode.option.id : null;
  const rawModeFromConfig = modeOptionId ? pending.configValues?.[modeOptionId] : undefined;
  const wantedMode =
    pending.modeId
    ?? (typeof rawModeFromConfig === "string" ? rawModeFromConfig : null);

  if (modeOptionId) handledConfigIds.add(modeOptionId);
  if (wantedMode && groups.mode && wantedMode !== currentModeId(groups.mode)) {
    if (isFullAccessMode(wantedMode) && modeChoices(groups.mode).some((choice) => choice.id === wantedMode)) {
      actions.push({ kind: "mode", modeId: wantedMode });
    } else if (groups.mode.kind === "config" && groups.mode.option.kind.type === "select") {
      const valid = groups.mode.option.kind.options.some(
        (choice) => choice.value === wantedMode && !choice.blocked,
      );
      if (valid) actions.push({ kind: "config", configId: groups.mode.option.id, value: wantedMode });
    } else if (
      groups.mode.kind === "legacy"
      && groups.mode.modes.some((mode) => mode.id === wantedMode && !mode.blocked)
    ) {
      actions.push({ kind: "mode", modeId: wantedMode });
    }
  }

  if (pending.configValues) {
    for (const [configId, value] of Object.entries(pending.configValues)) {
      if (handledConfigIds.has(configId)) continue;
      const option = liveControls.options?.find((candidate) => candidate.id === configId);
      if (!option) continue;
      if (option.kind.type === "boolean" && typeof value === "object" && value.type === "boolean") {
        if (option.kind.currentValue !== value.value) {
          actions.push({ kind: "config", configId: option.id, value });
        }
      } else if (option.kind.type === "select" && typeof value === "string") {
        const valid = option.kind.options.some((choice) => choice.value === value && !choice.blocked);
        if (valid && option.kind.currentValue !== value) {
          actions.push({ kind: "config", configId: option.id, value });
        }
      }
    }
  }

  return actions;
}
