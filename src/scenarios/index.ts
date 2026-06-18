import type { Scenario } from "../scenario";
import { refund } from "./refund";
import { pageWatcher } from "./pageWatcher";
import { pii } from "./pii";
import { support } from "./support";
import { sentiment } from "./sentiment";

// The registry. Add a scenario here and it shows up in the grid's dropdown.
export const SCENARIOS: Scenario[] = [refund, pageWatcher, pii, support, sentiment];
