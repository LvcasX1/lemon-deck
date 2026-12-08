import { action, type DialRotateEvent, SingletonAction, type WillAppearEvent, type WillDisappearEvent } from "@elgato/streamdeck";

import { dataUrl, keySvg, stripSvg, type Strip } from "../render";
import { poller } from "../snapshot";
import { agentsStrip, isStale, keyView, type KeyId, prsStrip, repoStrip, type Selection, usageStrip } from "../views";

const UUID = "com.lvcasx1.lemon-deck";

/** Where the dials point, shared by every dial: the Repo dial scopes Agents and PRs. */
const selection: Selection = { repo: 0, agents: 0, prs: 0, usage: 0 };

/** The last image sent to each action instance: only a change is sent again. */
const sent = new Map<string, string>();

/** Blink phase of alerting keys, flipped every second. */
let blinkOn = true;

const dials: DialBase[] = [];
const keys: MetricKey[] = [];

/** Redraws every visible dial and key. */
export function redrawAll(): void {
	for (const d of dials) d.redraw();
	for (const k of keys) k.redraw();
}

/** A dial whose touch-strip segment is one full SVG; turning it pages, pressing does nothing. */
abstract class DialBase extends SingletonAction {
	constructor() {
		super();
		dials.push(this);
	}

	/** The selection field this dial pages. */
	protected abstract readonly field: keyof Selection;
	protected abstract view(): Strip;

	override onWillAppear(ev: WillAppearEvent): void {
		sent.delete(ev.action.id);
		this.redraw();
	}

	override onWillDisappear(ev: WillDisappearEvent): void {
		sent.delete(ev.action.id);
	}

	override onDialRotate(ev: DialRotateEvent): void {
		selection[this.field] += ev.payload.ticks;
		this.rotated();
	}

	/** After a turn: redraw this dial (the Repo dial redraws the dials it scopes). */
	protected rotated(): void {
		this.redraw();
	}

	redraw(): void {
		const state = poller.current;
		const svg = stripSvg(this.view());
		const url = dataUrl(isStale(state) ? svg.replace("<svg ", '<svg opacity="0.5" ') : svg);
		for (const a of this.actions) {
			if (!a.isDial() || sent.get(a.id) === url) continue;
			sent.set(a.id, url);
			void a.setFeedback({ canvas: url });
		}
	}
}

@action({ UUID: `${UUID}.dial.repo` })
export class RepoDial extends DialBase {
	protected readonly field = "repo";
	protected view(): Strip {
		return repoStrip(poller.current.snapshot, selection);
	}
	protected override rotated(): void {
		selection.agents = 0;
		selection.prs = 0;
		for (const d of dials) d.redraw();
	}
}

@action({ UUID: `${UUID}.dial.agents` })
export class AgentsDial extends DialBase {
	protected readonly field = "agents";
	protected view(): Strip {
		return agentsStrip(poller.current.snapshot, selection);
	}
}

@action({ UUID: `${UUID}.dial.prs` })
export class PrsDial extends DialBase {
	protected readonly field = "prs";
	protected view(): Strip {
		return prsStrip(poller.current.snapshot, selection);
	}
}

@action({ UUID: `${UUID}.dial.usage` })
export class UsageDial extends DialBase {
	protected readonly field = "usage";
	protected view(): Strip {
		return usageStrip(poller.current.snapshot, selection);
	}
}

/** A key showing one total across every repo. Pressing does nothing. */
abstract class MetricKey extends SingletonAction {
	protected abstract readonly metric: KeyId;

	constructor() {
		super();
		keys.push(this);
	}

	override onWillAppear(ev: WillAppearEvent): void {
		sent.delete(ev.action.id);
		this.redraw();
	}

	override onWillDisappear(ev: WillDisappearEvent): void {
		sent.delete(ev.action.id);
	}

	redraw(): void {
		const state = poller.current;
		const v = keyView(this.metric, state.snapshot);
		const svg = keySvg({ ...v, alert: v.alert && (!v.blink || blinkOn), dim: isStale(state) });
		const url = dataUrl(svg);
		for (const a of this.actions) {
			if (!a.isKey() || sent.get(a.id) === url) continue;
			sent.set(a.id, url);
			void a.setImage(url);
		}
	}
}

@action({ UUID: `${UUID}.key.needs-you` })
export class NeedsYouKey extends MetricKey {
	protected readonly metric = "needs-you";
}
@action({ UUID: `${UUID}.key.merge-ready` })
export class MergeReadyKey extends MetricKey {
	protected readonly metric = "merge-ready";
}
@action({ UUID: `${UUID}.key.gate-fail` })
export class GateFailKey extends MetricKey {
	protected readonly metric = "gate-fail";
}
@action({ UUID: `${UUID}.key.stalled` })
export class StalledKey extends MetricKey {
	protected readonly metric = "stalled";
}
@action({ UUID: `${UUID}.key.over-budget` })
export class OverBudgetKey extends MetricKey {
	protected readonly metric = "over-budget";
}
@action({ UUID: `${UUID}.key.to-review` })
export class ToReviewKey extends MetricKey {
	protected readonly metric = "to-review";
}
@action({ UUID: `${UUID}.key.waiting` })
export class WaitingKey extends MetricKey {
	protected readonly metric = "waiting";
}
@action({ UUID: `${UUID}.key.weekly` })
export class WeeklyKey extends MetricKey {
	protected readonly metric = "weekly";
}

/** Flip the blink phase every second; only keys whose image changes are sent. */
export function startBlink(): void {
	setInterval(() => {
		blinkOn = !blinkOn;
		for (const k of keys) k.redraw();
	}, 1000);
}
