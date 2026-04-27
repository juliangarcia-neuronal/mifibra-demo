import { Resend } from 'resend'
import { NextRequest, NextResponse } from 'next/server'

function getResend() {
  const key = process.env.RESEND_API_KEY
  if (!key) throw new Error('RESEND_API_KEY is not set')
  return new Resend(key)
}

interface EmailPayload {
  ordenId: string
  nombre: string
  email: string
  telefono: string
  plan: { velocidad: number; precio: number; descripcion: string } | null
  direccion: string
  ciudad: string
  fechaInstalacion: string
  horario: string
}

function speedLabel(v: number) {
  return v >= 1000 ? `${v / 1000} Gbps` : `${v} Mbps`
}

function buildHtml(d: EmailPayload): string {
  const firstName = d.nombre.split(' ')[0]
  const planLabel = d.plan ? speedLabel(d.plan.velocidad) : '—'
  const planDesc = d.plan?.descripcion ?? ''
  const planPrice = d.plan ? `S/${d.plan.precio.toFixed(2)}/mes` : '—'

  return `<!DOCTYPE html>
<html lang="es">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>Bienvenido a MiFibra</title>
</head>
<body style="margin:0;padding:0;background:#f4f4f5;font-family:'Helvetica Neue',Helvetica,Arial,sans-serif;">

  <!-- Wrapper -->
  <table width="100%" cellpadding="0" cellspacing="0" style="background:#f4f4f5;padding:40px 16px;">
    <tr><td align="center">
      <table width="600" cellpadding="0" cellspacing="0" style="max-width:600px;width:100%;">

        <!-- Header pink -->
        <tr>
          <td style="background:#FF0091;border-radius:16px 16px 0 0;padding:36px 40px 32px;text-align:center;">
            <img
              src="https://mifibra-demo.vercel.app/images/logo-transparent.png"
              alt="MiFibra"
              width="150"
              style="display:block;margin:0 auto 24px;filter:brightness(0) invert(1);"
            />
            <h1 style="margin:0 0 8px;color:#ffffff;font-size:28px;font-weight:900;letter-spacing:-0.5px;">
              ¡Bienvenido a MiFibra, ${firstName}!
            </h1>
            <p style="margin:0;color:rgba(255,255,255,0.85);font-size:16px;font-weight:500;">
              Tu pedido ha sido confirmado. Prepárate para la mejor conexión de Perú.
            </p>
          </td>
        </tr>

        <!-- Promo image -->
        <tr>
          <td style="background:#FF0091;padding:0 40px 32px;text-align:center;">
            <img
              src="https://mifibra-demo.vercel.app/images/promo-f1.png"
              alt="MiFibra velocidad"
              style="width:100%;max-width:520px;border-radius:12px;display:block;margin:0 auto;"
            />
          </td>
        </tr>

        <!-- Order number banner -->
        <tr>
          <td style="background:#cc0074;padding:18px 40px;text-align:center;">
            <p style="margin:0;color:rgba(255,255,255,0.7);font-size:11px;font-weight:700;letter-spacing:2px;text-transform:uppercase;">
              Número de pedido
            </p>
            <p style="margin:6px 0 0;color:#ffffff;font-size:26px;font-weight:900;letter-spacing:2px;font-family:monospace;">
              ${d.ordenId}
            </p>
          </td>
        </tr>

        <!-- Body white -->
        <tr>
          <td style="background:#ffffff;padding:40px;">

            <p style="margin:0 0 28px;color:#374151;font-size:16px;line-height:1.7;">
              Hola <strong>${d.nombre}</strong>, gracias por elegir MiFibra.<br/>
              Tu contratación ha sido procesada con éxito. A continuación encontrarás el resumen de tu pedido.
            </p>

            <!-- Details card -->
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#f9fafb;border:1px solid #e5e7eb;border-radius:12px;overflow:hidden;margin-bottom:28px;">
              <tr>
                <td style="padding:20px 24px;border-bottom:1px solid #e5e7eb;">
                  <p style="margin:0 0 4px;color:#9ca3af;font-size:11px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;">Plan contratado</p>
                  <p style="margin:0;color:#111827;font-size:22px;font-weight:900;">${planLabel} <span style="color:#FF0091;">${planPrice}</span></p>
                  <p style="margin:4px 0 0;color:#6b7280;font-size:14px;">${planDesc}</p>
                </td>
              </tr>
              <tr>
                <td style="padding:16px 24px;border-bottom:1px solid #e5e7eb;">
                  <table width="100%" cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="color:#6b7280;font-size:13px;font-weight:600;">Titular</td>
                      <td align="right" style="color:#111827;font-size:13px;font-weight:700;">${d.nombre}</td>
                    </tr>
                  </table>
                </td>
              </tr>
              <tr>
                <td style="padding:16px 24px;border-bottom:1px solid #e5e7eb;">
                  <table width="100%" cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="color:#6b7280;font-size:13px;font-weight:600;">Teléfono</td>
                      <td align="right" style="color:#111827;font-size:13px;font-weight:700;">${d.telefono}</td>
                    </tr>
                  </table>
                </td>
              </tr>
              <tr>
                <td style="padding:16px 24px;border-bottom:1px solid #e5e7eb;">
                  <table width="100%" cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="color:#6b7280;font-size:13px;font-weight:600;">Dirección</td>
                      <td align="right" style="color:#111827;font-size:13px;font-weight:700;max-width:260px;word-break:break-word;text-align:right;">${d.direccion}${d.ciudad ? ', ' + d.ciudad : ''}</td>
                    </tr>
                  </table>
                </td>
              </tr>
              <tr>
                <td style="padding:16px 24px;border-bottom:1px solid #e5e7eb;">
                  <table width="100%" cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="color:#6b7280;font-size:13px;font-weight:600;">Fecha de instalación</td>
                      <td align="right" style="color:#111827;font-size:13px;font-weight:700;text-transform:capitalize;">${d.fechaInstalacion}</td>
                    </tr>
                  </table>
                </td>
              </tr>
              <tr>
                <td style="padding:16px 24px;">
                  <table width="100%" cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="color:#6b7280;font-size:13px;font-weight:600;">Horario</td>
                      <td align="right" style="color:#111827;font-size:13px;font-weight:700;">${d.horario}</td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>

            <!-- What's next -->
            <table width="100%" cellpadding="0" cellspacing="0" style="background:#fff7fb;border:1px solid #fce7f3;border-radius:12px;padding:20px 24px;margin-bottom:28px;">
              <tr>
                <td>
                  <p style="margin:0 0 12px;color:#FF0091;font-size:13px;font-weight:800;letter-spacing:1px;text-transform:uppercase;">¿Qué pasa ahora?</p>
                  <table cellpadding="0" cellspacing="0">
                    <tr>
                      <td style="padding:6px 0;color:#374151;font-size:14px;">
                        <span style="color:#FF0091;font-weight:900;margin-right:8px;">1.</span>
                        Recibirás una llamada de confirmación en las próximas horas.
                      </td>
                    </tr>
                    <tr>
                      <td style="padding:6px 0;color:#374151;font-size:14px;">
                        <span style="color:#FF0091;font-weight:900;margin-right:8px;">2.</span>
                        Un técnico certificado instalará tu fibra óptica en la fecha acordada.
                      </td>
                    </tr>
                    <tr>
                      <td style="padding:6px 0;color:#374151;font-size:14px;">
                        <span style="color:#FF0091;font-weight:900;margin-right:8px;">3.</span>
                        Disfruta del internet más rápido y estable del Perú.
                      </td>
                    </tr>
                  </table>
                </td>
              </tr>
            </table>

            <!-- CTA -->
            <table width="100%" cellpadding="0" cellspacing="0" style="margin-bottom:8px;">
              <tr>
                <td align="center">
                  <a
                    href="https://wa.me/51923418300"
                    style="display:inline-block;background:#25D366;color:#ffffff;font-size:15px;font-weight:800;text-decoration:none;padding:14px 36px;border-radius:50px;letter-spacing:0.3px;"
                  >
                    Contactar con soporte
                  </a>
                </td>
              </tr>
            </table>

          </td>
        </tr>

        <!-- Footer -->
        <tr>
          <td style="background:#111827;border-radius:0 0 16px 16px;padding:28px 40px;text-align:center;">
            <p style="margin:0 0 8px;color:rgba(255,255,255,0.4);font-size:12px;">
              © ${new Date().getFullYear()} MiFibra · El internet más rápido del Perú
            </p>
            <p style="margin:0;color:rgba(255,255,255,0.25);font-size:11px;">
              0 800 74 007 · mifibra.pe
            </p>
          </td>
        </tr>

      </table>
    </td></tr>
  </table>

</body>
</html>`
}

export async function POST(req: NextRequest) {
  try {
    const body: EmailPayload = await req.json()

    const resend = getResend()
    const { data, error } = await resend.emails.send({
      from: 'MiFibra <onboarding@resend.dev>',
      to: ['julian.garcia@neuronal.ai'],
      subject: `Nuevo pedido ${body.ordenId} — ${body.nombre}`,
      html: buildHtml(body),
    })

    if (error) {
      console.error('Resend error:', error)
      return NextResponse.json({ error }, { status: 500 })
    }

    return NextResponse.json({ id: data?.id })
  } catch (err) {
    console.error('send-email route error:', err)
    return NextResponse.json({ error: 'internal_error' }, { status: 500 })
  }
}
