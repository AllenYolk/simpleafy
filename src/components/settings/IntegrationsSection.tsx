import { useEffect, useState } from "react";
import { McpBrandIcon } from "@/components/ai/McpBrandIcon";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ZoteroSection } from "@/components/settings/ZoteroSection";
import { McpSection } from "@/components/settings/McpSection";
import { OverleafSection } from "@/components/settings/OverleafSection";
import {
  OverleafBrandIcon,
  ZoteroBrandIcon,
} from "@/components/settings/IntegrationBrandIcons";
import { useSettingsStore } from "@/store/settings";
import { useSettingsTab } from "@/components/settings/use-settings-tab";

const INTEGRATIONS_TABS = [
  "overleaf",
  "zotero",
  "oleafly-mcp",
] as const;

export function IntegrationsSection() {
  const [tab, setTab] = useSettingsTab("integrations", "overleaf", INTEGRATIONS_TABS);
  const [oleaflyMcpVisited, setOleaflyMcpVisited] = useState(tab === "oleafly-mcp");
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
    }
  }, [settingsOpen, scrollTarget, setScrollTarget, setTab]);

  return (
    <Tabs
      value={tab}
      onValueChange={(value) => {
        setTab(value);
        if (value === "oleafly-mcp") setOleaflyMcpVisited(true);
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
    </Tabs>
  );
}
