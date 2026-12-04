import http from 'k6/http';
import { check, sleep } from 'k6';
import { BASE_URL, renderHtmlSummary } from './config/thresholds.js';

export const options = {
  stages: [
    { duration: '5s', target: 5 },
    { duration: '10s', target: 45 },
    { duration: '10s', target: 5 },
    { duration: '5s', target: 0 },
  ],
  thresholds: {
    http_req_duration: ['p(95)<500'],
    http_req_failed: ['rate<0.02'],
  },
};

export function setup() {
  const res = http.post(
    `${BASE_URL}/api/v1/auth/login`,
    JSON.stringify({ email: 'aarav@finpay.test', password: 'FinPay@2026!' }),
    { headers: { 'Content-Type': 'application/json' } }
  );
  return { token: res.json('accessToken') };
}

export default function (data) {
  const headers = { Authorization: `Bearer ${data.token}` };
  const res = http.get(`${BASE_URL}/api/v1/transactions?page=1&limit=10`, { headers });
  check(res, { 'ledger 200 under burst spike': (r) => r.status === 200 });
  sleep(0.2);
}

export function handleSummary(data) {
  return {
    'reports/k6-spike-summary.html': renderHtmlSummary('FinPay Ledger API Spike Test', data),
  };
}
