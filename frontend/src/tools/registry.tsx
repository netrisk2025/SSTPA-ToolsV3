import type { ComponentType } from "react";
import type { ToolLaunchContext, ToolSlug } from "@/types/models";
import { NavigatorTool } from "./navigator/NavigatorTool";
import { RequirementsTool } from "./requirements/RequirementsTool";
import { UseCaseTool } from "./usecase/UseCaseTool";
import { StateTool } from "./state/StateTool";
import { FlowTool } from "./flow/FlowTool";
import { ConnectionTool } from "./connection/ConnectionTool";
import { AssetManagerTool } from "./assets/AssetManagerTool";
import { ContextTool } from "./context/ContextTool";
import { TraceTool } from "./trace/TraceTool";
import { GoalKeeperTool } from "./goalkeeper/GoalKeeperTool";
import { ReportsTool } from "./reports/ReportsTool";
import { MessageCenterTool } from "./messagecenter/MessageCenterTool";
import { AdminTool } from "./admin/AdminTool";
import { LossTool } from "./loss/LossTool";
import { AttackTool } from "./attack/AttackTool";
import { ControlsTool } from "./controls/ControlsTool";
import { ReferenceTool } from "./reference/ReferenceTool";

export interface AddonToolProps {
  context: ToolLaunchContext;
  onOpenNode?: (hid: string) => void;
  onOpenTool?: (slug: ToolSlug, focusHid?: string, mode?: string) => void;
  onSelectSoI?: (hid: string, name: string) => void;
}

export const TOOL_REGISTRY: Record<Exclude<ToolSlug, "workspace">, ComponentType<AddonToolProps>> = {
  navigator: NavigatorTool,
  requirements: RequirementsTool,
  usecase: UseCaseTool,
  state: StateTool,
  flow: FlowTool,
  connection: ConnectionTool,
  assets: AssetManagerTool,
  context: ContextTool,
  trace: TraceTool,
  goalkeeper: GoalKeeperTool,
  reports: ReportsTool,
  messagecenter: MessageCenterTool,
  admin: AdminTool,
  loss: LossTool,
  attack: AttackTool,
  controls: ControlsTool,
  reference: ReferenceTool,
};
