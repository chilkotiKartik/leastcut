"""Turn a cut into a firewall rule and its exact undo. Rules are shown, never executed."""
import re

from .network import Network


def firewall_rule(net: Network, link_id: str, plan_id: str) -> dict:
    if not re.fullmatch(r"LC-\d{4}", plan_id):
        raise ValueError("Bad plan id")
    link = net.links[link_id]
    src, dst = net.nodes[link.source], net.nodes[link.target]
    tail = f"-p tcp --dport {link.port} -m comment --comment {plan_id} -j DROP"
    if src.zone == dst.zone:   # the gateway never sees traffic inside one zone
        where, chain, match = dst.name, "INPUT", f"-s {src.ip}"
    elif src.kind == "router":
        where, chain, match = dst.name, "INPUT", f"-s {src.ip}"
    else:
        where, chain, match = "Gateway", "FORWARD", f"-s {src.ip} -d {dst.ip}"
    return {"link": link_id, "run_on": where,
            "apply": f"iptables -I {chain} 1 {match} {tail}",
            "undo": f"iptables -D {chain} {match} {tail}"}
