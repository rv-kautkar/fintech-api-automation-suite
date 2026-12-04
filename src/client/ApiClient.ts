import crypto from 'crypto';
import { APIRequestContext, APIResponse, TestInfo } from '@playwright/test';
import { assertWriteAllowed } from '../config/env';
import { attachExchangeLog } from './logger';

export interface RequestOptions {
  headers?: Record<string, string>;
  params?: Record<string, string | number | boolean>;
  data?: unknown;
  rawBody?: string;
}

export interface ApiCallResult<T = unknown> {
  status: number;
  headers: Record<string, string>;
  body: T;
  durationMs: number;
  correlationId: string;
  raw: APIResponse;
}

export class ApiClient {
  private token: string | null = null;

  constructor(
    private readonly request: APIRequestContext,
    private readonly testInfo?: TestInfo
  ) {}

  setToken(token: string | null): void {
    this.token = token;
  }

  async login(email: string, password: string): Promise<ApiCallResult<any>> {
    const res = await this.post<any>('/api/v1/auth/login', {
      data: { email, password },
    });
    if (res.status === 200 && res.body?.accessToken) {
      this.token = res.body.accessToken;
    }
    return res;
  }

  async get<T = unknown>(url: string, options: RequestOptions = {}): Promise<ApiCallResult<T>> {
    return this.send<T>('GET', url, options);
  }

  async post<T = unknown>(url: string, options: RequestOptions = {}): Promise<ApiCallResult<T>> {
    assertWriteAllowed(`POST ${url}`);
    return this.send<T>('POST', url, options);
  }

  async put<T = unknown>(url: string, options: RequestOptions = {}): Promise<ApiCallResult<T>> {
    assertWriteAllowed(`PUT ${url}`);
    return this.send<T>('PUT', url, options);
  }

  async delete<T = unknown>(url: string, options: RequestOptions = {}): Promise<ApiCallResult<T>> {
    assertWriteAllowed(`DELETE ${url}`);
    return this.send<T>('DELETE', url, options);
  }

  private async send<T>(
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    url: string,
    options: RequestOptions
  ): Promise<ApiCallResult<T>> {
    const correlationId = crypto.randomUUID();
    const headers: Record<string, string> = {
      'X-Correlation-ID': correlationId,
      ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      ...(options.data !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    };

    const start = Date.now();
    const response = await this.request.fetch(url, {
      method,
      headers,
      params: options.params,
      data: options.rawBody !== undefined ? options.rawBody : options.data,
    });
    const durationMs = Date.now() - start;

    const responseHeaders = response.headers();
    const rawText = await response.text();
    let parsedBody: unknown;
    try {
      parsedBody = rawText ? JSON.parse(rawText) : null;
    } catch {
      parsedBody = rawText;
    }

    await attachExchangeLog(this.testInfo, {
      method,
      url,
      correlationId,
      durationMs,
      requestHeaders: headers,
      requestBody: options.rawBody ?? options.data,
      status: response.status(),
      responseHeaders,
      responseBody: parsedBody,
    });

    return {
      status: response.status(),
      headers: responseHeaders,
      body: parsedBody as T,
      durationMs,
      correlationId,
      raw: response,
    };
  }
}
