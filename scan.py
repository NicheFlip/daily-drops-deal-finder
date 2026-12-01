"""Discover unverified deal leads from public RSS/Atom feeds. No retailer scraping."""
import datetime
import html
import json
import pathlib
import re
import urllib.error
import urllib.request
import xml.etree.ElementTree as ET
from html.parser import HTMLParser
from urllib.parse import parse_qs, quote, urlencode, urljoin, urlparse, urlunparse

ROOT = pathlib.Path(__file__).parent
AFFILIATE_TAG = 'dealstoday0b3-20'
# Same IDs as affiliate-links.js. Leave blank until Heather adds her Impact tracking IDs.
WALMART_IMPACT = {'accountId': '', 'adId': '', 'campaignId': ''}
USER_AGENT = 'DailyDropsResearch/1.0 (public RSS feed reader)'
FETCH_TIMEOUT = 12
MAX_PER_FEED = 80
MAX_LEADS = 400
MAX_FEED_BYTES = 2_000_000
BLOCKED = (
    'firearm', 'ammunition', 'gun safe', 'vape', 'nicotine', 'liquor', 'whiskey',
    'casino', 'sportsbook', 'lottery', 'pepper spray', 'switchblade',
)
AMAZON_HINTS = ('amazon', 'amzn.to', 'amzn.com')
WALMART_HINTS = ('walmart',)
GENERIC_HINTS = ('clearance', 'coupon', 'price mistake', 'price error', 'glitch')
ASIN_PATH = re.compile(r'/(?:dp|gp/product|gp/aw/d)/([A-Z0-9]{10})(?:[/?]|$)', re.I)
PRODUCT_URL = re.compile(
    r'https?://(?:www\.|smile\.)?(?:amazon\.com|amzn\.to|a\.co|link\.amazon|walmart\.com|goto\.walmart\.com)/[^\s"\'<>]+',
    re.I,
)
WALMART_IP = re.compile(r'/ip/(?:[^/]+/)?(\d{5,})(?:[/?]|$)', re.I)
PRICE_RE = re.compile(r'\$\s*(\d{1,4}(?:,\d{3})*(?:\.\d{1,2})?)')
COUPON_RE = re.compile(r'(?:promo|coupon|use|w/)\s*code\s+([A-Z0-9][A-Z0-9_-]{1,29})', re.I)
IMAGE_EXT = ('.jpg', '.jpeg', '.png', '.webp', '.gif')


def local_tag(el):
    return el.tag.split('}')[-1].lower() if hasattr(el, 'tag') else ''


def child_text(item, name):
    name = name.lower()
    for el in item:
        if local_tag(el) == name:
            return html.unescape(''.join(el.itertext()).strip())
    # Some feeds nest retailer/price one level down or use namespaced children.
    for el in item.iter():
        if el is item:
            continue
        if local_tag(el) == name:
            value = html.unescape(''.join(el.itertext()).strip())
            if value:
                return value
    return ''


def item_blob(item):
    bits = []
    for el in item.iter():
        tag = local_tag(el)
        if tag in ('title', 'description', 'encoded', 'summary', 'content', 'link', 'retailer', 'vendorname', 'price'):
            bits.append(''.join(el.itertext()) or '')
        href = el.attrib.get('href') or el.attrib.get('url') or ''
        if href:
            bits.append(href)
    return html.unescape(' '.join(bits))


def normalize_https(url):
    url = html.unescape(str(url or '').strip())
    if url.startswith('//'):
        url = 'https:' + url
    return url


def amazon_affiliate_url(value, asin_hint=''):
    asin = str(asin_hint or '').upper()
    if not re.fullmatch(r'[A-Z0-9]{10}', asin):
        asin = ''
    raw = str(value or '').strip()
    try:
        u = urlparse(raw)
        host = (u.hostname or '').lower()
        if host in ('link.amazon', 'amzn.to', 'a.co'):
            return raw
        if u.scheme in ('http', 'https') and (host == 'amazon.com' or host.endswith('.amazon.com')):
            query = [(k, v) for k, vs in parse_qs(u.query, keep_blank_values=True).items() if k != 'tag' for v in vs]
            query.append(('tag', AFFILIATE_TAG))
            return urlunparse(('https', u.netloc, u.path, u.params, urlencode(query), u.fragment))
    except Exception:
        pass
    if asin:
        return 'https://www.amazon.com/dp/' + asin + '?tag=' + AFFILIATE_TAG
    return raw


def walmart_affiliate_url(value):
    raw = str(value or '').strip()
    try:
        u = urlparse(raw)
        host = (u.hostname or '').lower()
        if u.scheme not in ('http', 'https'):
            return raw
        if host == 'goto.walmart.com' or host.endswith('.goto.walmart.com'):
            return raw
        if not (host == 'walmart.com' or host.endswith('.walmart.com')):
            return raw
        https = urlunparse(('https', u.netloc, u.path, u.params, u.query, u.fragment))
        ids = WALMART_IMPACT
        if not (ids.get('accountId') and ids.get('adId') and ids.get('campaignId')):
            return https
        return (
            'https://goto.walmart.com/c/'
            + ids['accountId'] + '/' + ids['adId'] + '/' + ids['campaignId']
            + '?u=' + quote(https, safe='')
        )
    except Exception:
        return raw


def affiliate_url(value, asin_hint=''):
    raw = str(value or '').strip()
    host = ''
    try:
        host = (urlparse(raw).hostname or '').lower()
    except Exception:
        pass
    if not raw and asin_hint:
        return amazon_affiliate_url('', asin_hint)
    if host.endswith('amazon.com') or host in ('link.amazon', 'amzn.to', 'a.co', 'smile.amazon.com'):
        return amazon_affiliate_url(raw, asin_hint)
    if host.endswith('walmart.com') or host == 'goto.walmart.com' or host.endswith('.goto.walmart.com'):
        return walmart_affiliate_url(raw)
    if asin_hint:
        return amazon_affiliate_url(raw, asin_hint)
    return raw


def extract_asin(value):
    raw = str(value or '').strip().upper()
    if re.fullmatch(r'[A-Z0-9]{10}', raw):
        return raw
    m = ASIN_PATH.search(str(value or ''))
    return m.group(1).upper() if m else ''


def extract_walmart_id(value):
    raw = str(value or '').strip()
    if re.fullmatch(r'\d{5,}', raw):
        return raw
    try:
        u = urlparse(raw)
        host = (u.hostname or '').lower()
        if host == 'goto.walmart.com' or host.endswith('.goto.walmart.com'):
            inner = (parse_qs(u.query).get('u') or [''])[0]
            if inner:
                return extract_walmart_id(inner)
        m = WALMART_IP.search(u.path or '')
        if m:
            return m.group(1)
    except Exception:
        pass
    m = WALMART_IP.search(raw)
    return m.group(1) if m else ''


def identity_url(value):
    """Canonical product URL used only for dedupe (no query, tags, or trailing slash)."""
    raw = str(value or '').strip()
    if not raw:
        return ''
    asin = extract_asin(raw)
    if asin:
        return 'https://www.amazon.com/dp/' + asin
    wm = extract_walmart_id(raw)
    if wm:
        return 'https://www.walmart.com/ip/' + wm
    try:
        u = urlparse(normalize_https(raw))
        host = (u.hostname or '').lower()
        if u.scheme not in ('http', 'https') or not host:
            return ''
        if host.startswith('www.'):
            host = host[4:]
        path = u.path or ''
        # Search/category pages are not product identity (query holds the real target).
        if host == 'amazon.com' or host.endswith('.amazon.com'):
            if not ASIN_PATH.search(path):
                return ''
        if 'walmart.com' in host and not WALMART_IP.search(path):
            return ''
        path = re.sub(r'/ref=.*', '', path)
        path = re.sub(r'/+$', '', path) or '/'
        return 'https://' + host + path.lower()
    except Exception:
        return raw.split('?')[0].rstrip('/').lower()


def normalized_title(value):
    return re.sub(r'[^a-z0-9]+', ' ', str(value or '').lower()).strip()


def title_price_key(deal):
    title = normalized_title((deal or {}).get('title'))
    if len(title) < 12:
        return ''
    try:
        n = float((deal or {}).get('price'))
    except (TypeError, ValueError):
        return ''
    if not (n > 0):
        return ''
    return 'tp:' + title[:160] + ':' + str(int(round(n * 100)))


def _clean_found_url(url):
    url = normalize_https(url).rstrip(').,];\'"')
    # Trim trailing HTML leftovers from RSS encoding.
    url = re.split(r'[&?]amp;|&lt;|&gt;|<', url, 1)[0] if '&lt;' in url or url.endswith('&amp') else url
    url = url.replace('&amp;', '&')
    return url


def extract_product_url(text, asin_hint=''):
    found = PRODUCT_URL.findall(text or '')
    ranked = []
    for raw in found:
        url = _clean_found_url(raw)
        try:
            u = urlparse(url)
        except Exception:
            continue
        host = (u.hostname or '').lower().replace('www.', '')
        path = (u.path or '').lower()
        if host in ('amzn.to', 'a.co', 'link.amazon'):
            ranked.append((2, url))
            continue
        if host.endswith('amazon.com') and ASIN_PATH.search(path):
            ranked.append((0, amazon_affiliate_url(url, extract_asin(url) or asin_hint)))
            continue
        if host.endswith('walmart.com') and ('/ip/' in path or '/wd/' in path) and 'plus' not in path:
            ranked.append((1, walmart_affiliate_url(url)))
            continue
        if host == 'goto.walmart.com':
            ranked.append((1, walmart_affiliate_url(url)))
    if ranked:
        ranked.sort(key=lambda x: x[0])
        return ranked[0][1]
    if asin_hint:
        return amazon_affiliate_url('', asin_hint)
    return ''


def extract_price(*parts):
    for part in parts:
        if part in (None, ''):
            continue
        raw = str(part).replace('$', '').replace(',', '').strip()
        try:
            n = float(raw)
            if 0 < n < 100000:
                return round(n, 2)
        except ValueError:
            m = PRICE_RE.search(str(part))
            if m:
                try:
                    n = float(m.group(1).replace(',', ''))
                    if 0 < n < 100000:
                        return round(n, 2)
                except ValueError:
                    pass
    return None


def extract_coupon(*parts):
    for part in parts:
        m = COUPON_RE.search(str(part or ''))
        if m:
            return m.group(1).upper()
    return ''


def classify_retailer(blob, product_url='', explicit='', vendor=''):
    for value in (explicit, vendor):
        v = str(value or '').strip().lower()
        if 'amazon' in v:
            return 'Amazon'
        if 'walmart' in v:
            return 'Walmart'
    host = ''
    try:
        host = (urlparse(product_url).hostname or '').lower()
    except Exception:
        pass
    if 'amazon' in host or host in ('amzn.to', 'a.co', 'link.amazon'):
        return 'Amazon'
    if 'walmart' in host:
        return 'Walmart'
    text = (blob or '').lower()
    if any(w in text for w in AMAZON_HINTS):
        return 'Amazon'
    if any(w in text for w in WALMART_HINTS):
        return 'Walmart'
    return 'Other / verify'


def should_keep(retailer, blob, is_partner):
    text = (blob or '').lower()
    if any(w in text for w in BLOCKED):
        return False
    if is_partner:
        return True
    if retailer in ('Amazon', 'Walmart'):
        return True
    return any(w in text for w in GENERIC_HINTS)


class DescriptionImage(HTMLParser):
    def __init__(self):
        super().__init__()
        self.src = ''

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if tag == 'img' and not self.src:
            self.src = a.get('data-src', '') or a.get('src', '') or a.get('data-original', '')
        if tag == 'meta' and a.get('property', '').lower() in ('og:image', 'twitter:image') and not self.src:
            self.src = a.get('content', '')


def looks_like_image(url):
    path = urlparse(url).path.lower()
    return any(path.endswith(ext) for ext in IMAGE_EXT)


def extract_image(item):
    for el in item.iter():
        tag = local_tag(el)
        candidate = normalize_https(el.attrib.get('url') or el.attrib.get('href') or '')
        media_type = (el.attrib.get('type') or el.attrib.get('medium') or '').lower()
        if candidate.startswith('https://') and tag in ('thumbnail', 'content', 'enclosure', 'image', 'imagelink', 'thumbnail-image'):
            if media_type.startswith('image') or looks_like_image(candidate) or tag in ('imagelink', 'thumbnail-image', 'thumbnail'):
                return candidate
        if tag in ('image', 'thumbnail', 'content', 'imagelink', 'thumbnail-image'):
            text_url = normalize_https((el.text or '').strip())
            if text_url.startswith('https://') and (looks_like_image(text_url) or tag in ('imagelink', 'thumbnail-image')):
                return text_url
    descriptions = []
    for el in item.iter():
        if local_tag(el) in ('description', 'encoded', 'summary', 'content'):
            descriptions.append(''.join(el.itertext()))
    desc = html.unescape(' '.join(descriptions))
    if desc:
        parser = DescriptionImage()
        try:
            parser.feed(desc[:100000])
        except Exception:
            pass
        candidate = normalize_https(parser.src)
        if candidate.startswith('https://'):
            return candidate
    return ''


def feed_link(item):
    link = child_text(item, 'link')
    if link.startswith('https://'):
        return link
    if link.startswith('http://'):
        return 'https://' + link[len('http://'):]
    for el in item.iter():
        if local_tag(el) == 'link':
            href = el.attrib.get('href', '')
            if href.startswith('https://'):
                return href
            if href.startswith('http://'):
                return 'https://' + href[len('http://'):]
    guid = child_text(item, 'guid')
    if guid.startswith('https://'):
        return guid
    return ''


def parse_feed_items(data, feed_name, is_partner=False, now=None):
    """Parse RSS/Atom bytes into lead dicts. Never raises on a bad item."""
    now = now or datetime.datetime.now(datetime.timezone.utc).isoformat()
    leads = []
    try:
        root = ET.fromstring(data)
    except Exception:
        return leads
    items = root.findall('.//item') or root.findall('.//{http://www.w3.org/2005/Atom}entry')
    for item in items[:MAX_PER_FEED]:
        try:
            title = html.unescape(re.sub('<[^>]*>', '', child_text(item, 'title')))[:200]
            link = feed_link(item)
            if not title or not link.startswith('https://'):
                continue
            blob = title + ' ' + item_blob(item)
            if any(w in blob.lower() for w in BLOCKED):
                continue
            asin = extract_asin(blob)
            product_url = extract_product_url(blob, asin)
            if product_url and not asin:
                asin = extract_asin(product_url)
            retailer = classify_retailer(
                blob,
                product_url,
                child_text(item, 'retailer'),
                child_text(item, 'vendorname'),
            )
            if not should_keep(retailer, blob, is_partner):
                continue
            price = extract_price(child_text(item, 'price'), title, blob)
            coupon = extract_coupon(title, blob)
            image = extract_image(item)
            lead = {
                'title': title,
                'url': link,
                'source': feed_name,
                'retailer': retailer,
                'firstSeen': now,
                'lastSeen': now,
                'imageUrl': image,
                'verified': False,
                'notes': 'Deal lead only. Verify retailer price and coupon terms.',
            }
            if product_url:
                lead['productUrl'] = product_url
            if asin:
                lead['asin'] = asin
            if price is not None:
                lead['price'] = price
            if coupon:
                lead['couponCode'] = coupon
            leads.append(lead)
        except Exception:
            continue
    return leads


def lead_keys(deal):
    """Identity keys: ASIN, Walmart item ID, canonical product URL, then title+price."""
    keys = []
    deal = deal or {}
    asin = extract_asin(deal.get('asin') or deal.get('productUrl') or deal.get('url') or '')
    if asin:
        keys.append('asin:' + asin)
    wm = extract_walmart_id(deal.get('walmartId') or deal.get('itemId') or deal.get('productUrl') or deal.get('url') or '')
    if wm:
        keys.append('wm:' + wm)
    for raw in (deal.get('productUrl'), deal.get('url')):
        ident = identity_url(raw)
        if ident:
            key = 'product:' + ident
            if key not in keys:
                keys.append(key)
    tp = title_price_key(deal)
    if tp and tp not in keys:
        keys.append(tp)
    return keys


def richness(deal):
    return (
        4 if deal.get('productUrl') else 0,
        2 if deal.get('asin') else 0,
        1 if deal.get('price') else 0,
        1 if deal.get('imageUrl') else 0,
        1 if deal.get('couponCode') else 0,
    )


def merge_leads(previous, incoming):
    """Dedupe by ASIN, Walmart ID, canonical URL, then title+price. Keep the richer record."""
    by_key = {}
    order = []

    def add(deal):
        keys = lead_keys(deal) or ['url:' + str(deal.get('url') or deal.get('title'))]
        existing = None
        existing_key = None
        for k in keys:
            if k in by_key:
                existing = by_key[k]
                existing_key = k
                break
        if existing is None:
            record = dict(deal)
            for k in keys:
                by_key[k] = record
            order.append(record)
            return
        first = existing.get('firstSeen') or deal.get('firstSeen')
        last = max(str(existing.get('lastSeen') or ''), str(deal.get('lastSeen') or ''))
        winner = deal if richness(deal) >= richness(existing) else existing
        loser = existing if winner is deal else deal
        merged = {**loser, **{k: v for k, v in winner.items() if v not in (None, '')}}
        if not merged.get('imageUrl'):
            merged['imageUrl'] = existing.get('imageUrl') or deal.get('imageUrl') or ''
        merged['firstSeen'] = first
        merged['lastSeen'] = last or merged.get('lastSeen')
        if existing.get('source') and deal.get('source') and existing.get('source') != deal.get('source'):
            seen = []
            for s in (winner.get('source'), loser.get('source'), existing.get('source'), deal.get('source')):
                if s and s not in seen:
                    seen.append(s)
            merged['source'] = seen[0]
            if len(seen) > 1:
                merged['alsoSeenOn'] = seen[1:]
        for k, rec in list(by_key.items()):
            if rec is existing:
                by_key[k] = merged
        for k in keys:
            by_key[k] = merged
        for i, rec in enumerate(order):
            if rec is existing:
                order[i] = merged
                break

    for deal in previous:
        add(deal)
    for deal in incoming:
        add(deal)
    return order


class FeedLinks(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        if tag != 'link':
            return
        a = dict(attrs)
        if 'alternate' in a.get('rel', '').lower() and any(t in a.get('type', '').lower() for t in ('rss+xml', 'atom+xml')):
            if a.get('href'):
                self.links.append(a['href'])


def is_challenge_page(data, status=None):
    """True when a response is a Vercel/Cloudflare bot wall, not a real deals page or feed."""
    if isinstance(data, (bytes, bytearray)):
        text = data[:20000].decode('utf-8', 'replace')
    else:
        text = str(data or '')[:20000]
    head = text.lower()
    if 'vercel security checkpoint' in head:
        return True
    if 'cdn-cgi/challenge' in head or 'cf-browser-verification' in head:
        return True
    if 'just a moment' in head and 'cloudflare' in head:
        return True
    if status in (401, 403, 429, 503) and any(
        marker in head for marker in (
            'vercel security checkpoint',
            'enable javascript to continue',
            'attention required',
            'failed to verify your browser',
        )
    ):
        return True
    return False


def fetch_response(url, user_agent, timeout=FETCH_TIMEOUT):
    """HTTPS GET that returns (final_url, body, status) even for 403/429 challenge pages."""
    if urlparse(url).scheme != 'https':
        raise ValueError('Only HTTPS feeds are fetched')
    req = urllib.request.Request(
        url,
        headers={
            'User-Agent': user_agent,
            'Accept': 'text/html,application/xhtml+xml,application/xml,application/rss+xml,application/json;q=0.9,*/*;q=0.8',
            'Accept-Language': 'en-US,en;q=0.9',
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=timeout) as response:
            status = int(getattr(response, 'status', 200) or 200)
            return response.geturl(), response.read(MAX_FEED_BYTES), status
    except urllib.error.HTTPError as exc:
        body = b''
        try:
            body = exc.read(MAX_FEED_BYTES)
        except Exception:
            pass
        return str(exc.geturl() or url), body, int(exc.code)


def fetch_bytes(url, user_agent, timeout=FETCH_TIMEOUT):
    final, data, status = fetch_response(url, user_agent, timeout=timeout)
    if is_challenge_page(data, status=status) or status >= 400:
        raise OSError(f'HTTP {status} from {urlparse(url).hostname}')
    return final, data


class _AnchorCollector(HTMLParser):
    def __init__(self):
        super().__init__()
        self.anchors = []
        self._href = None
        self._parts = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == 'a' and attrs.get('href'):
            self._flush()
            self._href = attrs.get('href')
            self._parts = []

    def handle_endtag(self, tag):
        if tag == 'a':
            self._flush()

    def handle_data(self, data):
        if self._href is not None:
            self._parts.append(data)

    def _flush(self):
        if self._href:
            self.anchors.append((self._href, ' '.join(self._parts)))
        self._href = None
        self._parts = []


def parse_html_product_leads(data, source, page_url='', now=None):
    """Collect publicly listed Amazon/Walmart product links from a 200 OK deals page."""
    if is_challenge_page(data):
        return []
    html_text = data.decode('utf-8', 'replace') if isinstance(data, (bytes, bytearray)) else str(data or '')
    now = now or datetime.datetime.now(datetime.timezone.utc).isoformat()
    parser = _AnchorCollector()
    try:
        parser.feed(html_text)
        parser._flush()
    except Exception:
        pass
    candidates = []
    for href, label in parser.anchors:
        abs_url = urljoin(page_url or '', href)
        product = extract_product_url(abs_url, extract_asin(abs_url))
        if product:
            title = re.sub(r'\s+', ' ', html.unescape(label or '')).strip()
            candidates.append((product, title, extract_price(label, title)))
    for raw in PRODUCT_URL.findall(html_text):
        product = extract_product_url(raw)
        if product:
            candidates.append((product, '', extract_price(raw)))
    leads = []
    seen = set()
    for product, title, price in candidates:
        ident = identity_url(product) or product
        if ident in seen:
            continue
        retailer = classify_retailer((title or '') + ' ' + product, product)
        if retailer not in ('Amazon', 'Walmart'):
            continue
        asin = extract_asin(product)
        wm = extract_walmart_id(product)
        if not title:
            title = ('Amazon deal ' + asin) if asin else (('Walmart item ' + wm) if wm else '')
        title = title[:200]
        if len(title) < 8:
            continue
        seen.add(ident)
        lead = {
            'title': title,
            'url': page_url or product,
            'productUrl': product,
            'source': source,
            'retailer': retailer,
            'firstSeen': now,
            'lastSeen': now,
            'imageUrl': '',
            'verified': False,
            'notes': 'Deal lead only. Verify retailer price and coupon terms.',
        }
        if asin:
            lead['asin'] = asin
        if price is not None:
            lead['price'] = price
        leads.append(lead)
        if len(leads) >= MAX_PER_FEED:
            break
    return leads


def read_partner_site(site, now=None):
    """One HTTPS fetch of a partner deals page. Never bypasses bot protection."""
    name = site.get('name') or 'site'
    url = site.get('url') or ''
    if urlparse(url).scheme != 'https':
        return [], []
    try:
        final, data, status = fetch_response(
            url, 'DailyDropsResearch/1.0 (public RSS discovery)', timeout=10
        )
    except Exception as exc:
        print('Site feed discovery unavailable:', name, type(exc).__name__)
        return [], []
    if is_challenge_page(data, status=status) or status >= 400:
        print(
            'Site blocks automated fetches:',
            name,
            'HTTP',
            status,
            'bot protection — open',
            url,
            'to paste deals into Ready to Post',
        )
        return [], []
    if urlparse(final).hostname != urlparse(url).hostname:
        return [], []
    page = data.decode('utf-8', 'replace')
    parser = FeedLinks()
    try:
        parser.feed(page)
    except Exception:
        pass
    feeds = []
    for href in parser.links[:3]:
        feed_url = urljoin(final, href)
        if urlparse(feed_url).scheme == 'https' and urlparse(feed_url).hostname == urlparse(url).hostname:
            feeds.append({'name': name, 'url': feed_url})
    html_leads = []
    if not feeds:
        html_leads = parse_html_product_leads(data, name, final, now=now)
        if html_leads:
            print('Site HTML leads:', name, len(html_leads), 'kept')
        else:
            print('No public RSS advertised:', name)
    return feeds, html_leads


def discover_public_feeds(config):
    # Discover explicitly advertised public RSS/Atom feeds on partner deal pages.
    # Do not crawl product pages or bypass access restrictions.
    found = []
    for site in config.get('sites', []):
        feeds, _leads = read_partner_site(site)
        found.extend(feeds)
    return found


def run_scan(root=None):
    root = pathlib.Path(root or ROOT)
    config = json.loads((root / 'feeds.json').read_text())
    out = root / 'data' / 'deals.json'
    previous = json.loads(out.read_text()).get('deals', []) if out.exists() else []
    now = datetime.datetime.now(datetime.timezone.utc).isoformat()
    site_names = {site['name'] for site in config.get('sites', [])}
    incoming = []
    extra_feeds = []
    for site in config.get('sites', []):
        feeds, html_leads = read_partner_site(site, now=now)
        extra_feeds.extend(feeds)
        incoming.extend(html_leads)
    for feed in list(config.get('feeds', [])) + extra_feeds:
        url = feed.get('url', '')
        if urlparse(url).scheme != 'https':
            continue
        try:
            _final, data = fetch_bytes(url, USER_AGENT, timeout=FETCH_TIMEOUT)
            leads = parse_feed_items(data, feed['name'], is_partner=feed['name'] in site_names, now=now)
            incoming.extend(leads)
            print('Feed ok:', feed['name'], len(leads), 'kept')
        except Exception as exc:
            print('Feed unavailable:', feed['name'], type(exc).__name__, str(exc)[:120])
    merged = merge_leads(previous, incoming)
    result = sorted(merged, key=lambda d: d.get('lastSeen') or '', reverse=True)[:MAX_LEADS]
    out.parent.mkdir(exist_ok=True)
    out.write_text(json.dumps({'updated': now, 'deals': result}, indent=2) + '\n')
    print(
        'Saved', len(result), 'unverified deal leads; with source photos:',
        sum(bool(d.get('imageUrl')) for d in result),
        'without photos:', sum(not d.get('imageUrl') for d in result),
        'with product links:', sum(bool(d.get('productUrl') or d.get('asin')) for d in result),
    )
    return result


if __name__ == '__main__':
    run_scan()
