import { registerRailTabs } from "@/contributions/tabs";
import { registerOmnibarCommands, registerPaletteCommands } from "@/contributions/commands";
import { registerContextProviders } from "@/contributions/context-providers";

let registered = false;

export function registerContributions() {
  if (registered) return;
  registered = true;
  registerRailTabs();
  registerOmnibarCommands();
  registerPaletteCommands();
  registerContextProviders();
}
