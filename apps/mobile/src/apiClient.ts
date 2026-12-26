export class MobileApiClient {
  constructor(
    private readonly baseUrl: string,
    private token: string | null = null,
  ) {}

  setToken(token: string | null): void {
    this.token = token;
  }

  private async request<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
    const res = await fetch(`${this.baseUrl}/api/v1${path}`, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const json = (await res.json()) as { success: boolean; data: T; error?: { message: string } };
    if (!res.ok || !json.success) {
      throw new Error(json.error?.message ?? `HTTP ${res.status}`);
    }
    return json.data;
  }

  getOverview() {
    return this.request<Record<string, unknown>>('/finance/reports/overview');
  }
  lookupBarcode(barcode: string) {
    return this.request<Record<string, unknown>>(`/products/by-barcode/${encodeURIComponent(barcode)}`);
  }
  sendVoiceCommand(transcript: string, languageCode: 'ta' | 'en' | 'hi' | 'te' | 'ml' | 'kn') {
    return this.request<Record<string, unknown>>('/ai/shopgpt/command', 'POST', { transcript, languageCode });
  }
  confirmAiAction(actionId: string) {
    return this.request<Record<string, unknown>>(`/ai/shopgpt/actions/${actionId}/confirm`, 'POST');
  }
  getFreshGuardAlerts(days = 30) {
    return this.request<Array<Record<string, unknown>>>(`/ai/freshguard?days=${days}`);
  }
  clockAttendance(employeeId: string, action: 'clock_in' | 'clock_out') {
    return this.request<Record<string, unknown>>('/finance/attendance', 'POST', { employeeId, action });
  }
  collectCustomerCredit(customerId: string, amountPaise: number, reason: string) {
    return this.request<Record<string, unknown>>(`/customers/${customerId}/collect-credit`, 'POST', { amountPaise, reason });
  }
}
