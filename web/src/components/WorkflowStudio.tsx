/**
 * Workflow Studio entry (`?view=workflows`, App.tsx loads this module on demand, so the studio — the node canvas
 * @xyflow/react included — is a chunk of its own and the main bundle does not grow with it).
 */
export { WorkflowStudioPage as WorkflowStudio } from "./workflow/WorkflowStudioPage";
