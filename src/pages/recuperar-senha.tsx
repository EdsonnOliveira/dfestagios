import Image from 'next/image';
import Link from 'next/link';
import { useState } from 'react';
import PublicIcon from '../components/PublicIcon';
import { requestStudentPasswordReset } from '../services/studentPasswordResetService';
import styles from '../styles/StudentRegistration.module.css';

function maskCpfInput(value: string): string {
  const n = value.replace(/\D/g, '').slice(0, 11);
  return n
    .replace(/^(\d{3})(\d)/, '$1.$2')
    .replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3')
    .replace(/\.(\d{3})(\d)/, '.$1-$2');
}

export default function RecuperarSenha() {
  const [cpf, setCpf] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState('');

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSuccess('');
    if (cpf.replace(/\D/g, '').length !== 11) {
      setError('Informe um CPF válido.');
      return;
    }
    setLoading(true);
    try {
      const result = await requestStudentPasswordReset(cpf);
      setSuccess(result.message);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : 'Não foi possível enviar o e-mail agora.'
      );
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
          <span>Lembrou a senha?</span>
          <Link href="/acesso-estudante" className={styles.headerLogin}>
            Entrar
          </Link>
        </div>
      </header>
      <main className={styles.main}>
        <div className={styles.visualCopy}>
          <span className={styles.eyebrow}>ÁREA DO ESTUDANTE</span>
          <h1>
            Recupere seu
            <br />
            <em>acesso.</em>
          </h1>
          <p className={styles.loginIntro}>
            Enviaremos um link seguro para o e-mail cadastrado no seu perfil.
          </p>
        </div>
        <div className={styles.card + ' ' + styles.loginCard}>
          <h2>Esqueci minha senha</h2>
          <p className={styles.subtitle}>
            Informe o CPF usado no cadastro. Se houver conta, o e-mail chega em
            poucos minutos.
          </p>
          {error && (
            <div className={styles.error} role="alert">
              {error}
            </div>
          )}
          {success && (
            <div
              className={styles.error}
              role="status"
              style={{
                background: '#edf6ff',
                borderColor: '#0866e9',
                color: '#0b174c',
              }}
            >
              {success}
            </div>
          )}
          <form onSubmit={submit}>
            <div className={styles.grid}>
              <label className={styles.wide}>
                CPF
                <div className={styles.input}>
                  <PublicIcon name="id" size={21} />
                  <input
                    required
                    inputMode="numeric"
                    autoComplete="username"
                    value={cpf}
                    onChange={(e) => setCpf(maskCpfInput(e.target.value))}
                    placeholder="000.000.000-00"
                    disabled={Boolean(success)}
                  />
                </div>
              </label>
            </div>
            <div className={styles.formActions}>
              <Link href="/acesso-estudante" className={styles.back}>
                Voltar
              </Link>
              <button
                type="submit"
                className={styles.submit}
                disabled={loading || Boolean(success)}
              >
                {loading ? 'Enviando...' : 'Enviar link por e-mail'}
                <PublicIcon name="arrowRight" size={21} />
              </button>
            </div>
          </form>
          <p className={styles.loginPrivacy}>
            <PublicIcon name="lock" size={17} /> Seus dados estão protegidos.
          </p>
        </div>
      </main>
    </div>
  );
}
