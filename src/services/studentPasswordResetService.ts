type RequestResetResult = {
  ok: boolean;
  message: string;
};

export async function requestStudentPasswordReset(
  cpf: string
): Promise<RequestResetResult> {
  const response = await fetch('/api/student-password-reset', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ cpf }),
  });

  const body = (await response.json().catch(() => ({}))) as {
    ok?: boolean;
    message?: string;
    error?: string;
  };

  if (!response.ok) {
    throw new Error(body.error || 'Não foi possível enviar o e-mail agora.');
  }

  return {
    ok: Boolean(body.ok),
    message:
      body.message ||
      'Se encontrarmos uma conta com este CPF, enviaremos um e-mail com o link para redefinir a senha.',
  };
}
