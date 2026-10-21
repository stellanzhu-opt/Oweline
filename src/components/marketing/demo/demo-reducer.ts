import type { DemoScenario, FailureCategory } from "./data";

export type DemoState = {
  scenario: DemoScenario;
  selectedInvoiceId: string;
  category: FailureCategory;
  tone: number;
  approvedIds: string[];
  skippedIds: string[];
  recoveredCents: number;
  toast: string | null;
};

export type DemoAction =
  | { type: "SET_SCENARIO"; scenario: DemoScenario }
  | { type: "SELECT_INVOICE"; id: string }
  | { type: "SET_CATEGORY"; category: FailureCategory }
  | { type: "SET_TONE"; tone: number }
  | { type: "APPROVE"; id: string; amountCents: number; email: string; message: string }
  | { type: "SKIP"; id: string; message: string }
  | { type: "CLEAR_TOAST" };

export const initialDemoState: DemoState = {
  scenario: "triage",
  selectedInvoiceId: "inv_acme",
  category: "soft",
  tone: 1,
  approvedIds: [],
  skippedIds: [],
  recoveredCents: 1288000,
  toast: null,
};

export function demoReducer(state: DemoState, action: DemoAction): DemoState {
  switch (action.type) {
    case "SET_SCENARIO":
      return { ...state, scenario: action.scenario, toast: null };
    case "SELECT_INVOICE":
      return { ...state, selectedInvoiceId: action.id };
    case "SET_CATEGORY":
      return { ...state, category: action.category };
    case "SET_TONE":
      return { ...state, tone: action.tone };
    case "APPROVE":
      if (state.approvedIds.includes(action.id)) return state;
      return {
        ...state,
        approvedIds: [...state.approvedIds, action.id],
        skippedIds: state.skippedIds.filter((id) => id !== action.id),
        recoveredCents: state.recoveredCents + action.amountCents,
        toast: action.message,
      };
    case "SKIP":
      if (state.skippedIds.includes(action.id)) return state;
      return {
        ...state,
        skippedIds: [...state.skippedIds, action.id],
        approvedIds: state.approvedIds.filter((id) => id !== action.id),
        toast: action.message,
      };
    case "CLEAR_TOAST":
      return { ...state, toast: null };
    default:
      return state;
  }
}

