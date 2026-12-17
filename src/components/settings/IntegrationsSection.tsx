import { invoke } from "@tauri-apps/api/core";
import { getConfig } from "@/lib/tauri";
import { notifyError } from "@/lib/toast";
import { SettingsToggleRow } from "./SettingsToggleRow";
import { BookCheck, Cloud } from "lucide-react";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { McpBrandIcon } from "@/components/ai/McpBrandIcon";
import { CloudSyncSection } from "@/components/settings/cloud/CloudSyncSection";
import {
  OverleafBrandIcon,
  ZoteroBrandIcon,
} from "@/components/settings/IntegrationBrandIcons";
import { McpSection } from "@/components/settings/McpSection";
import { OverleafSection } from "@/components/settings/OverleafSection";
import { useSettingsTab } from "@/components/settings/use-settings-tab";
import { ZoteroSection } from "@/components/settings/ZoteroSection";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useSettingsStore } from "@/store/settings";
import { useAiEnabled } from "@/store/ai-gate";

const INTEGRATIONS_TABS = [
  "overleaf",
  "zotero",
  "simpleafy-mcp",
  "cloud",
  "bibliography",
] as const;

function BibliographySettings() {
  const { t } = useTranslation(["references"]);
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  useEffect(() => {
    let active = true;
    void getConfig().then(config => {
      if (active) setEnabled(config.citation_verification_online !== false);
    }).catch(error => notifyError("load citation verification setting", error));
    return () => { active = false; };
  }, []);
  const change = async (value: boolean) => {
    setSaving(true);
    try {
      await invoke("set_citation_verification_online", { enabled: value });
      setEnabled(value);
    } catch (error) {
      notifyError("save citation verification setting", error);
    } finally {
      setSaving(false);
    }
  };
  return <SettingsToggleRow label={t(($) => $.references.verification.online)} description={t(($) => $.references.verification.privacy)} checked={enabled === true} disabled={enabled === null || saving} onChange={value => void change(value)} />;
}

export function IntegrationsSection() {
  const { t } = useTranslation(["cloud", "references"]);
  const aiEnabled = useAiEnabled();
  const [tab, setTab] = useSettingsTab("integrations", "overleaf", INTEGRATIONS_TABS);
  const [simpleafyMcpVisited, setSimpleafyMcpVisited] = useState(tab === "simpleafy-mcp");
  const [cloudVisited, setCloudVisited] = useState(tab === "cloud");
  const scrollTarget = useSettingsStore(
    (state) => state.settingsScrollTarget,
  );
  const setScrollTarget = useSettingsStore(
    (state) => state.setSettingsScrollTarget,
  );
  const settingsOpen = useSettingsStore((state) => state.settingsOpen);

  useEffect(() => {
    if (!settingsOpen) return;
    if (scrollTarget === "simpleafy-mcp" && !aiEnabled) {
      setScrollTarget(null);
      return;
    }
    if (scrollTarget === "overleaf") {
      setTab("overleaf");
      setScrollTarget(null);
    } else if (scrollTarget === "zotero") {
      setTab("zotero");
      setScrollTarget(null);
    } else if (scrollTarget === "simpleafy-mcp") {
      setTab("simpleafy-mcp");
      setSimpleafyMcpVisited(true);
      setScrollTarget(null);
    } else if (scrollTarget === "cloud") {
      setTab("cloud");
      setCloudVisited(true);
      setScrollTarget(null);
    }
  }, [aiEnabled, settingsOpen, scrollTarget, setScrollTarget, setTab]);

  // With AI off the MCP tab is gone, so a remembered tab cannot land on it.
  useEffect(() => {
    if (aiEnabled || tab !== "simpleafy-mcp") return;
    setTab("overleaf");
  }, [aiEnabled, tab, setTab]);

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        setTab(value);
        if (value === "simpleafy-mcp") setSimpleafyMcpVisited(true);
        if (value === "cloud") setCloudVisited(true);
      }}
      className="space-y-4"
    >
      <TabsList scrollable>
        <TabsTrigger value="overleaf" data-testid="integrations-tab-overleaf">
          <OverleafBrandIcon className="mr-1.5 size-3.5 text-[#47A141]" />
          {"Overleaf"}
        </TabsTrigger>
        <TabsTrigger value="zotero" data-testid="integrations-tab-zotero">
          <ZoteroBrandIcon className="mr-1.5 size-3.5 text-[#CC2936]" />
          {"Zotero"}
        </TabsTrigger>
        {aiEnabled && (
          <TabsTrigger
            value="simpleafy-mcp"
            data-testid="integrations-tab-simpleafy-mcp"
          >
            <McpBrandIcon className="mr-1.5 size-3.5" />
            {"Simpleafy MCP"}
          </TabsTrigger>
        )}
        <TabsTrigger value="bibliography">
          <BookCheck aria-hidden className="mr-1.5 size-3.5" />
          {t(($) => $.references.verification.settings)}
        </TabsTrigger>
        <TabsTrigger value="cloud" data-testid="integrations-tab-cloud">
          <Cloud aria-hidden strokeWidth={1.75} className="mr-1.5 size-3.5" />
          {t(($) => $.cloud.title)}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="overleaf">
        <OverleafSection />
      </TabsContent>
      <TabsContent value="bibliography"><BibliographySettings /></TabsContent>
      <TabsContent value="zotero">
        <ZoteroSection />
      </TabsContent>
      {aiEnabled && simpleafyMcpVisited ? (
        <TabsContent
          value="simpleafy-mcp"
          forceMount
          hidden={tab !== "simpleafy-mcp"}
        >
          <McpSection />
        </TabsContent>
      ) : null}
      {cloudVisited ? (
        <TabsContent
          value="cloud"
          forceMount
          hidden={tab !== "cloud"}
        >
          <CloudSyncSection />
        </TabsContent>
      ) : null}
    </Tabs>
  );
}
