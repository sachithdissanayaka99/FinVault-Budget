import { state } from '../state.js';

export function openMailtoFallback({ toEmail, username, tempPassword, owner, repo }) {
  const appUrl = `${window.location.origin}${window.location.pathname}`;
  const subject = encodeURIComponent(`FineVault-Budget Access Credentials (${owner}/${repo})`);
  const body = encodeURIComponent(
    `Hello ${username},\n\n` +
      `Your FineVault-Budget encrypted workspace account has been provisioned.\n\n` +
      `Application URL: ${appUrl}\n` +
      `GitHub Owner: ${owner}\n` +
      `Repository: ${repo}\n` +
      `Username: ${username}\n` +
      `Temporary Password: ${tempPassword}\n\n` +
      `Note: Your GitHub access token and workspace encryption keys are zero-knowledge wrapped to your password.\n`
  );
  window.open(`mailto:${encodeURIComponent(toEmail || '')}?subject=${subject}&body=${body}`, '_blank');
}

export async function sendCredentialsEmail({ toEmail, username, tempPassword }) {
  const { serviceId, templateId, publicKey } = state.session.emailjs || {};
  const { owner, repo } = state.session;
  const appUrl = `${window.location.origin}${window.location.pathname}`;

  if (!serviceId || !templateId || !publicKey || !toEmail) {
    openMailtoFallback({ toEmail, username, tempPassword, owner, repo });
    return { method: 'mailto', sent: true };
  }

  try {
    const res = await fetch('https://api.emailjs.com/api/v1.0/email/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        service_id: serviceId,
        template_id: templateId,
        user_id: publicKey,
        template_params: {
          to_email: toEmail,
          username,
          temp_password: tempPassword,
          repo_owner: owner,
          repo_name: repo,
          app_url: appUrl
        }
      })
    });

    if (!res.ok) {
      throw new Error(`EmailJS returned ${res.status}`);
    }
    return { method: 'emailjs', sent: true };
  } catch (err) {
    console.warn('EmailJS failed, falling back to mailto:', err);
    openMailtoFallback({ toEmail, username, tempPassword, owner, repo });
    return { method: 'mailto', sent: true };
  }
}
