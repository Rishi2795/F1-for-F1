#!/usr/bin/env python3
"""Is the live site reachable and locked down?  python scripts/check_site.py https://your-site.vercel.app

Standard library only. Exit code 0 = every check passed, 1 = at least one failed.
"""

from __future__ import annotations

import json
import sys
import urllib.error
import urllib.request


class _NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):  # noqa: ANN002, ANN003
        return None


def get(url: str) -> tuple[int, dict[str, str], bytes]:
    request = urllib.request.Request(url, headers={"User-Agent": "f1-site-check/1.0"})  # noqa: S310
    try:
        with urllib.request.build_opener(_NoRedirect).open(request, timeout=30) as response:
            return response.status, {k.lower(): v for k, v in response.headers.items()}, response.read()
    except urllib.error.HTTPError as error:
        return error.code, {k.lower(): v for k, v in error.headers.items()}, error.read()
    except OSError as error:
        return 0, {}, str(error).encode()


def checks(site: str) -> list[tuple[bool, str]]:
    plain, page, seasons = get(site.replace("https://", "http://")), get(site), get(f"{site}/data/seasons.json")
    absent, policy = get(f"{site}/data/no-such-file.json"), page[1].get("content-security-policy", "")
    try:
        listed = bool(json.loads(seasons[2])["seasons"])
    except (ValueError, KeyError, TypeError):
        listed = False
    return [
        (page[0] == 200, "the home page opens"),
        (plain[0] in (301, 302, 307, 308) and plain[1].get("location", "").startswith("https://"), "http is sent to https"),
        ("max-age" in page[1].get("strict-transport-security", ""), "browsers are told to stay on https"),
        ("default-src 'none'" in policy and "script-src 'self'" in policy, "the content security policy is enforced"),
        (page[1].get("x-content-type-options") == "nosniff", "files are only used as what they are"),
        (listed, "the data is served next to the site"),
        (absent[0] == 404, "a missing data file is a clean 404"),
    ]


def main() -> int:
    if len(sys.argv) != 2 or not sys.argv[1].startswith("https://"):
        sys.stderr.write(f"{__doc__}\n")
        return 2
    results = checks(sys.argv[1].rstrip("/"))
    for ok, name in results:
        sys.stdout.write(f"{'PASS' if ok else 'FAIL'}  {name}\n")
    return 0 if all(ok for ok, _ in results) else 1


if __name__ == "__main__":
    sys.exit(main())
