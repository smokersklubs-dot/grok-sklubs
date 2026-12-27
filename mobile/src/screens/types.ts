import type { NavigatorScreenParams } from "@react-navigation/native";
export type MainTabParams = { Bots: undefined; Inbox: undefined; Tasks: undefined; Settings: undefined };
export type RootStack = {
  Main: NavigatorScreenParams<MainTabParams> | undefined;
  Notifications: undefined;
  Chat: { botId: string };
  Details: { botId: string };
  /** The bot's screen: watch, or take control (control: true, e.g. from a takeover card). */
  Computer: { botId: string; control?: boolean };
  /** « Chantier »: read, approve, decide, stop (screens/Chantiers.tsx). */
  Chantiers: undefined;
  /** Mission dossiers and linked creation versions, read from the canonical work API. */
  Missions: undefined;
  /** L184 « Tableau de bord et chiffres »: pinned views and the account's numbers (screens/Dashboard.tsx). */
  Dashboard: undefined;
};
