import type { ComponentPropsWithRef, ComponentType, ReactNode } from "react";
import type { TemplatesTranslator } from "./messages";

/**
 * The UI primitives the new-project form borrows from the app, so this
 * package stays free of React component imports.
 */
export interface TemplatesKit {
  Input: ComponentType<ComponentPropsWithRef<"input">>;
  Button: ComponentType<{
    variant?: "default" | "secondary" | "outline" | "ghost" | "ghostPrimary" | "destructive" | "link";
    size?: "default" | "sm" | "lg" | "icon";
    onClick?: () => void;
    disabled?: boolean;
    className?: string;
    "aria-label"?: string;
    "data-testid"?: string;
    children?: ReactNode;
  }>;
  Tooltip: ComponentType<{ label: ReactNode; children: ReactNode }>;
  t: TemplatesTranslator;
}
