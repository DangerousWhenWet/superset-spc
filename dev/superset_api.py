'''Minimal Superset REST client for the dev scripts and integration tests (standard library only).'''
import http.cookiejar
import json
import os
import urllib.error
import urllib.request
from typing import Any, Optional

SUPERSET_URL = os.environ.get('SUPERSET_URL', 'http://localhost:8088')
USERNAME = os.environ.get('SUPERSET_USERNAME', 'admin')
PASSWORD = os.environ.get('SUPERSET_PASSWORD', 'admin')


class SupersetError(RuntimeError):
    '''A Superset API call failed; carries the HTTP status and response body.'''

    def __init__(self, status: int, body: str):
        super().__init__(f'HTTP {status}: {body[:2000]}')
        self.status = status
        self.body = body


class SupersetClient:
    '''Logged-in session: bearer token for authentication plus the session cookie and CSRF token Superset expects.'''

    def __init__(self, url: str = SUPERSET_URL, username: str = USERNAME, password: str = PASSWORD):
        self.url = url.rstrip('/')
        self._opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
        self._headers = {'Content-Type': 'application/json'}
        token = self.request('POST', '/api/v1/security/login',
                             {'username': username, 'password': password, 'provider': 'db', 'refresh': True})
        self._headers['Authorization'] = f"Bearer {token['access_token']}"
        self._headers['X-CSRFToken'] = self.request('GET', '/api/v1/security/csrf_token/')['result']
        self._headers['Referer'] = self.url

    def request(self, method: str, path: str, payload: Optional[dict] = None, raw: bool = False) -> Any:
        '''
        Send a JSON request and return the decoded JSON response, or with `raw` the response text (e.g. a CSV);
        raises SupersetError on HTTP errors.
        '''
        data = json.dumps(payload).encode() if payload is not None else None
        req = urllib.request.Request(f'{self.url}{path}', data=data, method=method, headers=self._headers)
        try:
            with self._opener.open(req, timeout=120) as response:
                body = response.read()
                return body.decode() if raw else json.loads(body or b'null')
        except urllib.error.HTTPError as exc:
            raise SupersetError(exc.code, exc.read().decode(errors='replace')) from exc

    def find(self, resource: str, **match: Any) -> Optional[dict]:
        '''First item of /api/v1/<resource>/ whose fields equal `match` (dev-sized lists only), or None.'''
        items = self.request('GET', f'/api/v1/{resource}/?q=(page_size:100)')['result']
        return next((item for item in items if all(item.get(k) == v for k, v in match.items())), None)


def is_reachable(url: str = SUPERSET_URL) -> bool:
    '''True if a Superset instance answers its health check at `url`.'''
    try:
        with urllib.request.urlopen(f'{url.rstrip("/")}/health', timeout=3) as response:
            return response.status == 200
    except (urllib.error.URLError, OSError):
        return False
