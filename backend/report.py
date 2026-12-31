from datetime import datetime, timedelta


def incident_report(state: dict) -> str:
    names = {n["id"]: n["name"] for n in state["nodes"]}
    seen = datetime.fromisoformat(state["detected_at"])
    of = lambda s: [f"{n['name']} ({n['ip']})" for n in state["nodes"] if n["state"] == s] or ["None"]
    lines = [
        "# Incident report: DRAFT, review before sending", "",
        "> Generated from a simulated incident. A person must check every field.", "",
        f"- **Type of incident:** {state['alerts'][0]['kind']}",
        f"- **Noticed at:** {seen:%d %b %Y, %H:%M:%S UTC}",
        f"- **CERT-In six-hour deadline:** {seen + timedelta(hours=6):%d %b %Y, %H:%M:%S UTC}",
        f"- **Confirmed infected:** {', '.join(of('infected'))}",
        f"- **Suspected:** {', '.join(of('suspected'))}",
        f"- **Critical system reached:** {'Yes' if state['breached'] else 'Not seen'}",
        "- **Reporting officer:** _to be filled in_", "", "## Evidence", ""]
    lines += [f"- {names[a['node']]}: {a['kind']}. {'; '.join(a['reasons'])}" for a in state["alerts"]]
    lines += ["", "## Actions taken", ""]
    lines += [f"- {a['at'][11:19]} UTC, {a['by']}: {a['text']}" for a in state["log"]]
    if state["applied"]:
        lines += ["", "## Blocks in place", ""] + [f"- On {r['run_on']}: `{r['apply']}`" for r in state["applied"]["rules"]]
    return "\n".join(lines) + "\n"
