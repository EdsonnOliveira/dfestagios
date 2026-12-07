import Image from 'next/image';
import Link from 'next/link';
import { useRouter } from 'next/router';
import { useMemo, useState } from 'react';
import { confirmPasswordReset } from 'firebase/auth';
import PublicIcon from '../components/PublicIcon';
import { auth } from '../lib/firebase';
import styles from '../styles/StudentRegistration.module.css';

export default function RedefinirSenha() {
  const router = useRouter();
  const oobCode = useMemo(() => {
    const value = router.query.oobCode;
    return typeof value === 'string' ? value : '';
  }, [router.query.oobCode]);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    if (!oobCode) {
      setError('Link inválido ou incompleto. Solicite um novo e-mail.');
      return;
    }
    if (password.length < 6) {
      setError('A senha deve ter pelo menos 6 caracteres.');
      return;
    }
    if (password !== confirmPassword) {
      setError('As senhas não coincidem.');
      return;
    }
    setLoading(true);
    try {
      await confirmPasswordReset(auth, oobCode, password);
      setSuccess(true);
    } catch (cause) {
      const code =
        cause && typeof cause === 'object' && 'code' in cause
          ? String(cause.code)
          : '';
      if (code === 'auth/expired-action-code') {
        setError('Este link expirou. Solicite um novo e-mail.');
      } else if (code === 'auth/invalid-action-code') {
        setError('Este link é inválido ou já foi usado. Solicite um novo e-mail.');
      } else if (code === 'auth/weak-password') {
        setError('Escolha uma senha com pelo menos 6 caracteres.');
      } else {
        setError('Não foi possível redefinir a senha. Tente novamente.');
      }
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className={styles.page}>
      <Image
        src="/paulo/acesso-estudante.png"
        alt=""
        fill
        priority
        sizes="100vw"
        className={styles.background}
      />
      <header className={styles.header}>
        <Link href="/" aria-label="DF Estágios — página inicial">
          <Image src="/logo.png" alt="DF Estágios" width={285} height={123} priority />
        </Link>
        <div className={styles.headerAction}>
          <span>Já redefiniu?</span>
          <Link href="/acesso-estudante" className={styles.headerLogin}>
            Entrar
          </Link>
        </div>
      </header>
      <main className={styles.main}>
        <div className={styles.visualCopy}>
          <span className={styles.eyebrow}>ÁREA DO ESTUDANTE</span>
          <h1>
            Crie uma
            <br />
            <em>nova senha.</em>
          </h1>
          <p className={styles.loginIntro}>
            Depois é só entrar com seu CPF e a senha nova.
          </p>
        </div>
        <div className={styles.card + ' ' + styles.loginCard}>
          {success ? (
            <div className={styles.success}>
              <h2>Senha atualizada</h2>
              <p>Pronto. Agora você já pode entrar com o CPF e a nova senha.</p>
              <Link href="/acesso-estudante" className={styles.submit}>
                Ir para o login
                <PublicIcon name="arrowRight" size={21} />
              </Link>
            </div>
          ) : (
            <>
              <h2>Nova senha</h2>
              <p className={styles.subtitle}>
                Digite e confirme a senha que você quer usar a partir de agora.
              </p>
              {error && (
                <div className={styles.error} role="alert">
                  {error}
                </div>
              )}
              {!oobCode && router.isReady && (
                <div className={styles.error} role="alert">
                  Link inválido. Volte e solicite um novo e-mail.
                </div>
              )}
              <form onSubmit={submit}>
                <div className={styles.grid}>
                  <label className={styles.wide}>
                    Nova senha
                    <div className={styles.input}>
                      <PublicIcon name="lock" size={21} />
                      <input
                        required
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        minLength={6}
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        placeholder="Pelo menos 6 caracteres"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword((value) => !value)}
                        className={styles.showPassword}
                      >
                        {showPassword ? 'Ocultar' : 'Mostrar'}
                      </button>
                    </div>
                  </label>
                  <label className={styles.wide}>
                    Confirmar senha
                    <div className={styles.input}>
                      <PublicIcon name="lock" size={21} />
                      <input
                        required
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        minLength={6}
                        value={confirmPassword}
                        onChange={(e) => setConfirmPassword(e.target.value)}
                        placeholder="Digite a senha novamente"
                      />
                    </div>
                  </label>
                </div>
                <div className={styles.formActions}>
                  <Link href="/recuperar-senha" className={styles.back}>
                    Pedir novo link
                  </Link>
                  <button
                    type="submit"
                    className={styles.submit}
                    disabled={loading || !oobCode}
                  >
                    {loading ? 'Salvando...' : 'Salvar nova senha'}
                    <PublicIcon name="arrowRight" size={21} />
                  </button>
                </div>
              </form>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
