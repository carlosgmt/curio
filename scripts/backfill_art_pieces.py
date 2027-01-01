#!/usr/bin/env python3
"""
Idempotent Art Pieces backfill for Purchase Hub + Curio (HTTP API only, zero host SQLite writes).

Usage:
  python3 scripts/backfill_art_pieces.py --dry-run
  python3 scripts/backfill_art_pieces.py --apply [--curio-url http://127.0.0.1:3000/curio] [--curio-bearer TOKEN | --curio-cookie COOKIE]

Live Curio DB is inspected strictly via read-only `?mode=ro&immutable=1` in --dry-run.
All live mutations in --apply go strictly through Purchase Hub + Curio HTTP APIs.
"""

from __future__ import annotations

import argparse
import json
import os
import sqlite3
import sys
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

DEFAULT_PURCHASE_HUB_URL = os.environ.get("PURCHASE_HUB_API_URL", "http://127.0.0.1:8760").rstrip("/")
DEFAULT_CURIO_URL = os.environ.get("CURIO_BASE_URL", "http://127.0.0.1:3000/curio").rstrip("/")
CURIO_RO_DB = Path.home() / "dockermounts/curio/curio.db"
PURCHASES_RO_DB = Path.home() / "dockermounts/purchases/purchases.db"
SYNC_SECRET_PATH = Path.home() / "dockermounts/curio/.sync-secret"

# 13 owned art & print purchases discovered from Scrooge + Gmail (2016–2026)
OWNED_ART_PIECES: list[dict[str, Any]] = [
    {
        "slug": "marina-ester-castaldo-prints-2026",
        "title": "Prints (×2)",
        "artist": "Marina Ester Castaldo",
        "acquired_at": "2026-02-02",
        "price_paid_cents": 24800,
        "currency": "CHF",
        "retailer": "Marina Ester Castaldo (London)",
        "art_format": "print",
        "subtype": "print",
        "dimensions_cm": "70 × 100 cm",
        "framed": True,
        "frame_details": "2× Hornbach Bilderrahmen Holz Buonarotti eiche 70×100 cm",
        "provenance": "Marina Ester Castaldo (London)",
        "private_state": {
            "quantity": 2,
            "customsCostCents": 4175,
            "framingCostCents": 13980,
        },
        "notes": "Two prints (218.30 + 29.70 CHF); Swiss customs 41.75 CHF (2026-03-02, Aduana cuadros); 2× Hornbach oak frames 70×100 cm (139.80 CHF, 2026-02-05).",
    },
    {
        "slug": "vlc-newspaper-readers-2024",
        "title": "VLC Newspaper Readers",
        "artist": None,
        "acquired_at": "2024-10-21",
        "price_paid_cents": 4000,
        "currency": "EUR",
        "retailer": "Manual",
        "art_format": "print",
        "subtype": "print",
        "provenance": "Valencia",
        "notes": "Recorded in Scrooge (Furniture & Decoration) as 'Lámina vlc newspaper readers'.",
    },
    {
        "slug": "lamina-nov-2023",
        "title": "Lámina (Nov 2023)",
        "artist": None,
        "acquired_at": "2023-11-12",
        "price_paid_cents": 6000,
        "currency": "EUR",
        "retailer": "Manual",
        "art_format": "print",
        "subtype": "print",
        "notes": "Recorded in Scrooge (Furniture & Decoration) as 'Lámina'. Artist/title editable in Curio.",
    },
    {
        "slug": "shoji-ueda-prints-2023",
        "title": "Láminas Ueda Shoji",
        "artist": "Shoji Ueda",
        "acquired_at": "2023-03-26",
        "price_paid_cents": 660000,
        "currency": "JPY",
        "retailer": "Manual",
        "art_format": "photography",
        "subtype": "photograph",
        "provenance": "Japan",
        "notes": "Recorded in Scrooge (Art) as 'Láminas Ueda Shoji' (6,600 JPY).",
    },
    {
        "slug": "a-salgado-lamina-2022",
        "title": "Lámina A. Salgado",
        "artist": "A. Salgado",
        "acquired_at": "2022-12-20",
        "price_paid_cents": 4500,
        "currency": "EUR",
        "retailer": "Manual",
        "art_format": "print",
        "subtype": "print",
        "notes": "Recorded in Scrooge (Art) as 'Lámina A. Salgado'.",
    },
    {
        "slug": "lamina-ua-2022",
        "title": "Lámina UA",
        "artist": None,
        "acquired_at": "2022-03-08",
        "price_paid_cents": 8000,
        "currency": "EUR",
        "retailer": "Manual",
        "art_format": "print",
        "subtype": "print",
        "notes": "Recorded in Scrooge (Furniture & Decoration) as 'Lamina UA'.",
    },
    {
        "slug": "camille-deniau-bespoke-framed-embossing-2022",
        "title": "Bespoke Framed Embossing",
        "artist": "Camille Deniau",
        "acquired_at": "2022-01-28",
        "price_paid_cents": 30573,
        "currency": "CHF",
        "retailer": "PROJECT.ROOTS",
        "art_format": "engraving",
        "subtype": "engraving",
        "medium": "Bespoke paper embossing",
        "framed": True,
        "provenance": "PROJECT.ROOTS (projectrootsart.com, UK)",
        "private_state": {
            "orderRef": "PROJECT.ROOTS #200432",
        },
        "notes": "£245.00 (305.73 CHF). Shipped via Parcelforce UK (2022-02-28); recorded in Scrooge as 'Grabado Project Roots'.",
    },
    {
        "slug": "laminas-vezelay-2021",
        "title": "Láminas Vézelay",
        "artist": None,
        "acquired_at": "2021-10-28",
        "price_paid_cents": 14000,
        "currency": "EUR",
        "retailer": "Manual",
        "art_format": "print",
        "subtype": "print",
        "provenance": "Vézelay",
        "notes": "Recorded in Scrooge (Furniture & Decoration) as 'Laminas Vezelay'.",
    },
    {
        "slug": "ira-lombardia-venus-impudens-xi-2021",
        "title": "Venus Impudens XI",
        "artist": "Ira Lombardía",
        "acquired_at": "2021-04-15",
        "price_paid_cents": 312250,
        "currency": "EUR",
        "retailer": "Galería Alarcón Criado",
        "art_format": "original",
        "subtype": "photograph",
        "edition": "Unique",
        "edition_size": 1,
        "signed": True,
        "certificate_of_authenticity": True,
        "provenance": "Galería Alarcón Criado, Sevilla",
        "private_state": {
            "customsCostCents": 29085,
        },
        "notes": "Impudens Venus series (3,000 EUR work + 122.50 EUR shipping/insurance). Signed CoA from artist; Swiss customs 290.85 CHF (2021-04-22).",
    },
    {
        "slug": "lamina-hanoi-2019",
        "title": "Lámina Hanoi",
        "artist": None,
        "acquired_at": "2019-08-24",
        "price_paid_cents": 280,
        "currency": "EUR",
        "retailer": "Manual",
        "art_format": "print",
        "subtype": "print",
        "provenance": "Hanoi",
        "notes": "Recorded in Scrooge (Furniture & Decoration) as 'Lamina Hanoi'.",
    },
    {
        "slug": "bordado-rosalia-2019",
        "title": "Bordado Rosalía",
        "artist": None,
        "acquired_at": "2019-08-10",
        "price_paid_cents": 3500,
        "currency": "EUR",
        "retailer": "Manual",
        "art_format": "textile",
        "subtype": "textile",
        "medium": "Embroidery",
        "notes": "Recorded in Scrooge (Furniture & Decoration) as 'Bordado Rosalia'.",
    },
    {
        "slug": "adam-jeppesen-cerro-ar-2017",
        "title": "Cerro AR",
        "artist": "Adam Jeppesen",
        "acquired_at": "2017-03-01",
        "price_paid_cents": 95000,
        "currency": "EUR",
        "retailer": "ARCOmadrid",
        "art_format": "photography",
        "subtype": "photograph",
        "provenance": "ARCOmadrid",
        "notes": "Recorded in Scrooge (Art) as 'Foto Adam Jeppesen, Cerro AR, ARCO'.",
    },
    {
        "slug": "egon-schiele-seated-woman-1917-poster-2016",
        "title": "Seated Woman with Bent Knee (Mujer del Artista, 1917)",
        "artist": "Egon Schiele",
        "acquired_at": "2016-10-12",
        "price_paid_cents": 1299,
        "currency": "EUR",
        "retailer": "Amazon.es / 1art1_es",
        "art_format": "poster",
        "subtype": "poster",
        "year_created": "1917",
        "dimensions_cm": "91 × 61 cm",
        "provenance": "Amazon.es / 1art1_es",
        "private_state": {
            "orderRef": "403-7341041-4733148",
        },
        "notes": "Amazon.es Marketplace order #403-7341041-4733148 via 1art1_es (Poster Schiele).",
    },
    {
        "slug": "ferdinand-hodler-dents-du-midi-chesieres-1912-print",
        "title": "Les Dents du Midi von Chesières aus, 1912",
        "artist": "Ferdinand Hodler",
        "year_created": "1912",
        "acquired_at": None,
        "price_paid_cents": None,
        "currency": "CHF",
        "retailer": "Kunstmuseum Basel",
        "art_format": "print",
        "subtype": "print",
        "medium": "Fine art print (Kunstdruck)",
        "dimensions_cm": "50 × 70 cm",
        "collection_or_museum": "Kunstmuseum Basel",
        "provenance": "Kunstmuseum Basel Shop",
        "canonical_url": "https://shop.kunstmuseumbasel.ch/en/product/59215",
        "hero_image_url": "https://upload.wikimedia.org/wikipedia/commons/f/fe/Hodler_-_Die_Dents_du_Midi_von_Chesi%C3%A8res_aus_-_1912.jpg",
        "notes": "Kunstmuseum Basel Shop #59215 (50 × 70 cm Kunstdruck).",
    },
]

# Wishlist pieces (Curio only)
WISHLIST_ART_PIECES: list[dict[str, Any]] = [
    {
        "title": "Esperando lo inevitable",
        "artist": "Alex Llovet",
        "stance": "wishlist",
        "artFormat": "photography",
        "subtype": "photograph",
        "edition": "Edition of 7",
        "editionSize": 7,
        "framed": False,
        "provenance": "Fifty Dots Gallery, Barcelona",
        "personalNotes": "Inquired Feb 2021 via art@carlosgmt.com; €537.19 ex-VAT + ~€50 shipping, unframed diptych.",
        "pushToPurchaseHub": False,
    },
    {
        "title": "SOMNIA Amatista",
        "artist": "Isabel Mendoza (Morisqueta House)",
        "stance": "wishlist",
        "artFormat": "textile",
        "subtype": "textile",
        "medium": "Hand-painted acoustic wall art on 100% sustainable wool",
        "edition": "Unique (handmade)",
        "certificateOfAuthenticity": True,
        "provenance": "Morisqueta House",
        "canonicalUrl": "https://morisquetahouse.com/es/products/somnia-amatista",
        "personalNotes": "SOMNIA collection textile wall art by Morisqueta House (from €190; available in 30×40, 50×70, 70×100 cm; box-framed with CoA).",
        "pushToPurchaseHub": False,
    },
]

# Existing IG architecture / interior / renovation saves to reclassify as subtype="architecture"
ARCHITECTURE_CREATOR_KEYWORDS = (
    "joinery structures",
    "laura calleeuw",
    "marta sánchez",
    "marta sanchez",
    "e m m a",
    "rabadán",
    "rabadan",
    "pulso estudio",
    "cosa.microhouse",
    "christopher sitzler",
    "missiato design",
    "mark sun",
    "kollektiv-werk",
    "hirt kinetics",
    "somewhere i would like to live",
    "scarpa andre",
    "iwanbaan",
    "atelier pierre thibault",
)


def norm_key(title: str | None, artist: str | None) -> str:
    t = " ".join((title or "").lower().split())
    a = " ".join((artist or "").lower().split())
    return f"{t}|{a}"


def is_architecture_item(title: str | None, creator: str | None) -> bool:
    hay = f"{creator or ''} {title or ''}".lower()
    if any(k in hay for k in ARCHITECTURE_CREATOR_KEYWORDS):
        return True
    if any(
        k in hay
        for k in (
            "residential renovation",
            "apartment renovation",
            "interior architecture",
            "staircase design",
            "kitchen design",
            "microhouse design",
            "villa valls",
            "les abouts house",
            "modern residence",
            "concrete effect wall",
            "hollow ceramic bricks",
        )
    ):
        return True
    return False


def http_json(
    url: str,
    method: str = "GET",
    payload: dict[str, Any] | None = None,
    headers: dict[str, str] | None = None,
    timeout: int = 30,
) -> tuple[int, Any]:
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    hdrs = {"Accept": "application/json", **(headers or {})}
    data = None
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        hdrs["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, method=method, headers=hdrs)
    try:
        with opener.open(req, timeout=timeout) as resp:
            raw = resp.read().decode("utf-8")
            return resp.status, json.loads(raw) if raw else {}
    except urllib.error.HTTPError as e:
        raw = e.read().decode("utf-8", errors="replace")
        try:
            return e.code, json.loads(raw)
        except Exception:
            return e.code, {"error": raw}


def load_curio_headers(args: argparse.Namespace) -> dict[str, str]:
    headers: dict[str, str] = {}
    bearer = args.curio_bearer or os.environ.get("CURIO_TOKEN", "").strip()
    cookie = args.curio_cookie or os.environ.get("CURIO_COOKIE", "").strip()
    if bearer:
        headers["Authorization"] = f"Bearer {bearer}"
    if cookie:
        headers["Cookie"] = cookie
    if not bearer and not cookie:
        sync_secret = load_sync_secret()
        if sync_secret:
            headers["X-Curio-Sync-Secret"] = sync_secret
    return headers


def load_sync_secret() -> str:
    env = os.environ.get("CURIO_SYNC_SECRET", "").strip()
    if env:
        return env
    if SYNC_SECRET_PATH.is_file():
        return SYNC_SECRET_PATH.read_text(encoding="utf-8").strip()
    return ""


def build_curio_patch_from_owned(spec: dict[str, Any]) -> dict[str, Any]:
    patch: dict[str, Any] = {
        "title": spec["title"],
        "artist": spec.get("artist"),
        "stance": "owned",
        "artFormat": spec["art_format"],
        "subtype": spec["subtype"],
        "pushToPurchaseHub": False,
    }
    if spec.get("acquired_at"):
        patch["acquiredAt"] = spec["acquired_at"]
    if spec.get("price_paid_cents") is not None:
        patch["pricePaidCents"] = spec["price_paid_cents"]
        patch["pricePaidCurrency"] = spec["currency"]
    for src, dst in (
        ("year_created", "yearCreated"),
        ("medium", "medium"),
        ("dimensions_cm", "dimensionsCm"),
        ("edition", "edition"),
        ("edition_size", "editionSize"),
        ("signed", "signed"),
        ("framed", "framed"),
        ("frame_details", "frameDetails"),
        ("collection_or_museum", "collectionOrMuseum"),
        ("provenance", "provenance"),
        ("certificate_of_authenticity", "certificateOfAuthenticity"),
        ("canonical_url", "canonicalUrl"),
        ("hero_image_url", "heroImageUrl"),
        ("notes", "personalNotes"),
    ):
        if src in spec and spec[src] is not None:
            patch[dst] = spec[src]
    if spec.get("private_state"):
        patch["privateState"] = spec["private_state"]
    return patch


def run_dry_run() -> int:
    existing_ph_titles: set[str] = set()
    if PURCHASES_RO_DB.is_file():
        pconn = sqlite3.connect(f"file://{PURCHASES_RO_DB}?mode=ro&immutable=1", uri=True)
        for (name,) in pconn.execute("SELECT canonical_name FROM products WHERE merged_into_id IS NULL"):
            existing_ph_titles.add((name or "").strip().lower())
        pconn.close()

    existing_curio_art: list[tuple[str, str, str | None, str | None]] = []
    if CURIO_RO_DB.is_file():
        cconn = sqlite3.connect(f"file://{CURIO_RO_DB}?mode=ro&immutable=1", uri=True)
        existing_curio_art = list(
            cconn.execute(
                "SELECT id, title, brand_or_creator, subtype FROM items WHERE kind='artwork' AND archived_at IS NULL"
            )
        )
        cconn.close()

    existing_keys = {norm_key(t, a) for _, t, a, _ in existing_curio_art}
    arch_candidates = [
        (iid, t, a)
        for iid, t, a, sub in existing_curio_art
        if sub != "architecture" and is_architecture_item(t, a)
    ]
    keep_art = [
        (iid, t, a)
        for iid, t, a, sub in existing_curio_art
        if not is_architecture_item(t, a)
    ]

    print(f"DRY RUN — Purchase Hub & Curio Art Pieces Backfill")
    print(f"\n1. Owned art & print pieces to upsert ({len(OWNED_ART_PIECES)}):")
    for spec in OWNED_ART_PIECES:
        key = norm_key(spec["title"], spec.get("artist"))
        alt_title = f"{spec['artist']} — {spec['title']}" if spec.get("artist") else spec["title"]
        in_ph = (
            spec["title"].strip().lower() in existing_ph_titles
            or alt_title.strip().lower() in existing_ph_titles
        )
        in_curio = key in existing_keys or norm_key(alt_title, spec.get("artist")) in existing_keys
        price_str = (
            f"{spec['price_paid_cents']/100:.2f} {spec['currency']}"
            if spec.get("price_paid_cents") is not None
            else "price unknown"
        )
        date_str = spec.get("acquired_at") or "date unknown"
        print(
            f"  - {date_str} | {spec.get('artist') or 'Unknown'} — {spec['title']} "
            f"({price_str}, {spec['art_format']}) | ph_exists={in_ph} curio_exists={in_curio}"
        )

    print(f"\n2. Wishlist pieces to create in Curio only ({len(WISHLIST_ART_PIECES)}):")
    for w in WISHLIST_ART_PIECES:
        in_curio = norm_key(w["title"], w.get("artist")) in existing_keys
        print(f"  - {w.get('artist')} — {w['title']} ({w.get('edition')}, {w.get('provenance')}) | curio_exists={in_curio}")

    print(f"\n3. Existing IG artwork items ({len(existing_curio_art)} total):")
    print(f"  - Reclassify to subtype='architecture': {len(arch_candidates)}")
    for iid, t, a in arch_candidates:
        print(f"      [ARCH] {iid[:8]} {a or '?'} — {t}")
    print(f"  - Keep in Art Pieces (Liked): {len(keep_art)}")
    for iid, t, a in keep_art:
        print(f"      [ART ] {iid[:8]} {a or '?'} — {t}")

    return 0


def run_apply(args: argparse.Namespace) -> int:
    ph_url = args.purchase_hub_url.rstrip("/")
    curio_url = args.curio_url.rstrip("/")
    curio_headers = load_curio_headers(args)
    sync_secret = load_sync_secret()

    # Step 1: Insert all 13 owned pieces idempotently into Purchase Hub
    slug_to_ph_id: dict[str, str] = {}
    for spec in OWNED_ART_PIECES:
        raw_cents = spec.get("price_paid_cents")
        price_val = (raw_cents / 100.0) if raw_cents is not None else 0.0
        payload = {
            "idempotency_key": f"art-backfill:{spec['slug']}",
            "canonical_name": f"{spec['artist']} — {spec['title']}" if spec.get("artist") else spec["title"],
            "brand": spec.get("artist"),
            "category": "Art",
            "item_kind": "durable",
            "price": price_val,
            "currency": spec["currency"],
            "retailer": spec["retailer"],
            "owner_scope": "home",
            "notes": spec.get("notes"),
            "tags": ["art-backfill", spec["art_format"]],
        }
        if spec.get("acquired_at"):
            payload["order_date"] = spec["acquired_at"]
        if spec.get("canonical_url"):
            payload["source_url"] = spec["canonical_url"]
        if spec.get("hero_image_url"):
            payload["image_url"] = spec["hero_image_url"]
        status, body = http_json(
            f"{ph_url}/api/products",
            method="POST",
            payload=payload,
            headers={"Sec-Fetch-Site": "same-origin"},
        )
        if status not in (200, 201) or not body.get("product_id"):
            print(f"[ERROR] Purchase Hub insert failed for {spec['slug']}: {status} {body}", file=sys.stderr)
            return 1
        slug_to_ph_id[spec["slug"]] = str(body["product_id"])
        print(f"[PH] {spec['slug']} -> {body['product_id']} (status={status})")

    # Step 2: Load existing Curio art pieces via HTTP API
    status, listing = http_json(
        f"{curio_url}/api/v1/art?includeArchitecture=true&limit=500",
        method="GET",
        headers=curio_headers,
    )
    if status != 200 or not isinstance(listing, dict) or "pieces" not in listing:
        print(
            f"[ERROR] Curio GET /api/v1/art failed ({status}): {listing}. "
            "Provide --curio-bearer or --curio-cookie if auth is required.",
            file=sys.stderr,
        )
        return 1

    # Optionally trigger purchase_hub sync first so Curio links Purchase Hub items automatically
    if sync_secret:
        sync_headers = {**curio_headers, "X-Curio-Sync-Secret": sync_secret}
        s_code, s_body = http_json(
            f"{curio_url}/api/v1/sync/purchase-hub",
            method="POST",
            payload={"force": True},
            headers=sync_headers,
            timeout=90,
        )
        print(f"[SYNC] purchase-hub -> {s_code}: {s_body}")
        status, listing = http_json(
            f"{curio_url}/api/v1/art?includeArchitecture=true&limit=500",
            method="GET",
            headers=curio_headers,
        )
        if status != 200:
            print(f"[ERROR] Failed reloading Curio art list after sync: {status}", file=sys.stderr)
            return 1

    existing_pieces: list[dict[str, Any]] = listing["pieces"]
    by_ph_id = {p["purchaseHubProductId"]: p for p in existing_pieces if p.get("purchaseHubProductId")}
    by_key = {norm_key(p.get("title"), p.get("artist")): p for p in existing_pieces}

    # Step 3: Enrich synced pieces or create missing ones in Curio
    for spec in OWNED_ART_PIECES:
        ph_id = slug_to_ph_id[spec["slug"]]
        patch = build_curio_patch_from_owned(spec)
        target = by_ph_id.get(ph_id) or by_key.get(norm_key(spec["title"], spec.get("artist")))
        if not target:
            alt_title = f"{spec['artist']} — {spec['title']}" if spec.get("artist") else spec["title"]
            target = by_key.get(norm_key(alt_title, spec.get("artist")))
        if target:
            s_code, s_body = http_json(
                f"{curio_url}/api/v1/art/{urllib.parse.quote(target['id'])}",
                method="PATCH",
                payload=patch,
                headers=curio_headers,
            )
            if s_code != 200:
                print(f"[ERROR] Curio PATCH failed for {spec['slug']}: {s_code} {s_body}", file=sys.stderr)
                return 1
            print(f"[CURIO PATCH] {spec['slug']} -> {target['id']}")
        else:
            s_code, s_body = http_json(
                f"{curio_url}/api/v1/art",
                method="POST",
                payload=patch,
                headers=curio_headers,
            )
            if s_code not in (200, 201):
                print(f"[ERROR] Curio POST failed for {spec['slug']}: {s_code} {s_body}", file=sys.stderr)
                return 1
            print(f"[CURIO POST] {spec['slug']} -> {s_body.get('piece', {}).get('id')}")

    # Step 4: Upsert wishlist pieces (Curio only)
    for w in WISHLIST_ART_PIECES:
        if norm_key(w["title"], w.get("artist")) in by_key:
            print(f"[WISHLIST SKIP] Already exists: {w['artist']} — {w['title']}")
            continue
        s_code, s_body = http_json(
            f"{curio_url}/api/v1/art",
            method="POST",
            payload=w,
            headers=curio_headers,
        )
        if s_code not in (200, 201):
            print(f"[ERROR] Wishlist POST failed for {w['title']}: {s_code} {s_body}", file=sys.stderr)
            return 1
        print(f"[WISHLIST POST] {w['artist']} — {w['title']} -> {s_body.get('piece', {}).get('id')}")

    # Step 5: Reclassify IG architecture saves
    arch_updated = 0
    for p in existing_pieces:
        if p.get("subtype") == "architecture" or p.get("stance") == "owned":
            continue
        if is_architecture_item(p.get("title"), p.get("artist")):
            s_code, s_body = http_json(
                f"{curio_url}/api/v1/art/{urllib.parse.quote(p['id'])}",
                method="PATCH",
                payload={"subtype": "architecture", "artFormat": "architecture"},
                headers=curio_headers,
            )
            if s_code != 200:
                print(f"[WARN] Architecture PATCH failed for {p['id']}: {s_code} {s_body}", file=sys.stderr)
                continue
            arch_updated += 1
            print(f"[ARCH] {p['id'][:8]} {p.get('artist') or '?'} — {p['title']}")

    print(f"\nDone. Owned={len(OWNED_ART_PIECES)}, Wishlist={len(WISHLIST_ART_PIECES)}, Reclassified arch={arch_updated}.")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Backfill Art Pieces into Purchase Hub & Curio.")
    mode = parser.add_mutually_exclusive_group()
    mode.add_argument("--dry-run", action="store_true", help="Inspect & print planned actions without writes (default).")
    mode.add_argument("--apply", action="store_true", help="Execute HTTP API backfill against Purchase Hub and Curio.")
    parser.add_argument("--purchase-hub-url", default=DEFAULT_PURCHASE_HUB_URL)
    parser.add_argument("--curio-url", default=DEFAULT_CURIO_URL)
    parser.add_argument("--curio-bearer", default="")
    parser.add_argument("--curio-cookie", default="")
    args = parser.parse_args()

    if args.apply:
        return run_apply(args)
    return run_dry_run()


if __name__ == "__main__":
    raise SystemExit(main())
