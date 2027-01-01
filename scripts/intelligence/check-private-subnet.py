#!/usr/bin/env python3
"""Read-only preflight for a NEW private Docker subnet, never modifies host settings."""
import argparse
import ipaddress
import json
import subprocess
import sys

PRIVATE = tuple(ipaddress.ip_network(x) for x in ('10.0.0.0/8', '172.16.0.0/12', '192.168.0.0/16'))


def validate(subnet, networks, routes):
    candidate = ipaddress.ip_network(subnet, strict=True)
    if candidate.version != 4 or not 24 <= candidate.prefixlen <= 28 or not any(candidate.subnet_of(p) for p in PRIVATE):
        raise ValueError('candidate_must_be_rfc1918_ipv4_slash24_to_28')
    occupied = []
    for network in networks:
        config = network['IPAM'].get('Config') or []
        for entry in config:
            if entry.get('Subnet'):
                occupied.append(ipaddress.ip_network(entry['Subnet'], strict=False))
    for route in routes:
        dst = route.get('dst')
        if dst and dst != 'default':
            other = ipaddress.ip_network(dst, strict=False)
            if other.prefixlen:
                occupied.append(other)
    if any(other.version == 4 and candidate.overlaps(other) for other in occupied):
        raise ValueError('candidate_overlaps_existing_network_or_route')
    return {'status': 'available', 'subnet': str(candidate), 'networks_checked': len(networks), 'routes_checked': len(routes)}


def query(*args):
    return subprocess.check_output(args, text=True, timeout=30, stderr=subprocess.DEVNULL)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('subnet')
    args = parser.parse_args()
    try:
        ids = query('docker', 'network', 'ls', '-q').split()
        if not ids:
            raise ValueError('docker_network_inventory_empty')
        networks = json.loads(query('docker', 'network', 'inspect', *ids))
        routes = json.loads(query('ip', '-j', 'route', 'show', 'table', 'all'))
        if not isinstance(networks, list) or len(networks) != len(ids) or not isinstance(routes, list) or not routes:
            raise ValueError('inventory_incomplete')
        print(json.dumps(validate(args.subnet, networks, routes)))
        return 0
    except (ValueError, KeyError, TypeError, OSError, subprocess.SubprocessError) as error:
        code = str(error) if isinstance(error, ValueError) and str(error).startswith(('candidate_', 'docker_', 'inventory_')) else 'inventory_or_candidate_invalid'
        print(json.dumps({'status': 'blocked', 'reason': code}))
        return 1


if __name__ == '__main__':
    sys.exit(main())
