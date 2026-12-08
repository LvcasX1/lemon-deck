import streamDeck from "@elgato/streamdeck";

import {
	AgentsDial,
	GateFailKey,
	MergeReadyKey,
	NeedsYouKey,
	OverBudgetKey,
	PrsDial,
	redrawAll,
	RepoDial,
	StalledKey,
	startBlink,
	ToReviewKey,
	UsageDial,
	WaitingKey,
	WeeklyKey,
} from "./actions/deck";
import { poller } from "./snapshot";

streamDeck.logger.setLevel("info");

for (const a of [
	new RepoDial(),
	new AgentsDial(),
	new PrsDial(),
	new UsageDial(),
	new NeedsYouKey(),
	new MergeReadyKey(),
	new GateFailKey(),
	new StalledKey(),
	new OverBudgetKey(),
	new ToReviewKey(),
	new WaitingKey(),
	new WeeklyKey(),
]) {
	streamDeck.actions.registerAction(a);
}

let reported = false;
poller.subscribe((state) => {
	if (state.error) streamDeck.logger.warn(`snapshot failed: ${state.error}`);
	else if (!reported && state.snapshot) {
		reported = true;
		streamDeck.logger.info(`first snapshot: ${state.snapshot.repos.length} repos, totals ${JSON.stringify(state.snapshot.totals)}`);
	}
	redrawAll();
});
poller.start();
startBlink();

streamDeck.connect();
