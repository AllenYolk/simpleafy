import { Cloud } from "lucide-react";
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

const INTEGRATIONS_TABS = [
  "overleaf",
  "zotero",
  "oleafly-mcp",
  "cloud",
] as const;

export function IntegrationsSection() {
  const { t } = useTranslation(["cloud"]);
  const [tab, setTab] = useSettingsTab("integrations", "overleaf", INTEGRATIONS_TABS);
  const [oleaflyMcpVisited, setOleaflyMcpVisited] = useState(tab === "oleafly-mcp");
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
    if (scrollTarget === "overleaf") {
      setTab("overleaf");
      setScrollTarget(null);
    } else if (scrollTarget === "zotero") {
      setTab("zotero");
      setScrollTarget(null);
    } else if (scrollTarget === "oleafly-mcp") {
      setTab("oleafly-mcp");
      setOleaflyMcpVisited(true);
      setScrollTarget(null);
    } else if (scrollTarget === "cloud") {
      setTab("cloud");
      setCloudVisited(true);
      setScrollTarget(null);
    }
  }, [settingsOpen, scrollTarget, setScrollTarget, setTab]);

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        setTab(value);
        if (value === "oleafly-mcp") setOleaflyMcpVisited(true);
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
        <TabsTrigger
          value="oleafly-mcp"
          data-testid="integrations-tab-oleafly-mcp"
        >
          <McpBrandIcon className="mr-1.5 size-3.5" />
          {"Simpleafy MCP"}
        </TabsTrigger>
        <TabsTrigger value="cloud" data-testid="integrations-tab-cloud">
          <Cloud aria-hidden strokeWidth={1.75} className="mr-1.5 size-3.5" />
          {t(($) => $.cloud.title)}
        </TabsTrigger>
      </TabsList>
      <TabsContent value="overleaf">
        <OverleafSection />
      </TabsContent>
      <TabsContent value="zotero">
        <ZoteroSection />
      </TabsContent>
      {oleaflyMcpVisited ? (
        <TabsContent
          value="oleafly-mcp"
          forceMount
          hidden={tab !== "oleafly-mcp"}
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
