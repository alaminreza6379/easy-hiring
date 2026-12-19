import { SUPPORTED_CODE_LANGUAGES } from '../../../src/lib/ecosystem.ts';

export interface SandboxExecutionResult {
  configured: boolean;
  status: string;
  stdout: string;
  stderr: string;
  compileOutput: string;
  runtimeMs: number | null;
  memoryKb: number | null;
  message: string;
}

export async function runInSandbox(params: {
  sourceCode: string;
  language: string;
  stdin?: string;
}): Promise<SandboxExecutionResult> {
  const apiUrl = process.env['JUDGE0_API_URL']?.replace(/\/+$/, '');
  const apiKey = process.env['JUDGE0_API_KEY'];
  const langMeta = SUPPORTED_CODE_LANGUAGES.find((l) => l.id === params.language.toLowerCase());

  if (!langMeta) {
    return {
      configured: Boolean(apiUrl),
      status: 'unsupported_language',
      stdout: '',
      stderr: '',
      compileOutput: '',
      runtimeMs: null,
      memoryKb: null,
      message: `Language "${params.language}" is not supported by the execution runner.`,
    };
  }

  if (!apiUrl) {
    return {
      configured: false,
      status: 'sandbox_not_configured',
      stdout: '',
      stderr: '',
      compileOutput: '',
      runtimeMs: null,
      memoryKb: null,
      message:
        'Live sandbox code execution requires JUDGE0_API_URL to be configured on the server. Untrusted code is never executed inside the main web server. Your code and test submission are safely saved for human review.',
    };
  }

  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (apiKey) {
      headers['X-RapidAPI-Key'] = apiKey;
      headers['X-Auth-Token'] = apiKey;
    }

    const res = await fetch(`${apiUrl}/submissions?base64_encoded=false&wait=true`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        source_code: params.sourceCode,
        language_id: langMeta.judge0Id,
        stdin: params.stdin ?? '',
        cpu_time_limit: 5,
        memory_limit: 128000,
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      return {
        configured: true,
        status: 'sandbox_error',
        stdout: '',
        stderr: body.slice(0, 500),
        compileOutput: '',
        runtimeMs: null,
        memoryKb: null,
        message: `Sandbox execution service returned HTTP ${res.status}.`,
      };
    }

    const data = (await res.json()) as {
      stdout?: string | null;
      stderr?: string | null;
      compile_output?: string | null;
      time?: string | null;
      memory?: number | null;
      status?: { id: number; description: string };
    };

    return {
      configured: true,
      status: data.status?.description || 'completed',
      stdout: data.stdout || '',
      stderr: data.stderr || '',
      compileOutput: data.compile_output || '',
      runtimeMs: data.time ? Math.round(Number(data.time) * 1000) : null,
      memoryKb: data.memory ?? null,
      message: data.status?.description || 'Execution finished.',
    };
  } catch (err) {
    return {
      configured: true,
      status: 'sandbox_unreachable',
      stdout: '',
      stderr: '',
      compileOutput: '',
      runtimeMs: null,
      memoryKb: null,
      message: `Unable to reach sandbox execution service: ${err instanceof Error ? err.message : 'network error'}.`,
    };
  }
}
