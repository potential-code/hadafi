/**
 * A minimal SMTP server for tests that need to see which email was sent
 * without Mailpit. The dev mailer (mail/mailer.ts) sends to SMTP_HOST:SMTP_PORT,
 * localhost:1025 by default, so the sink listens there. If the port is taken
 * (Mailpit is running), start() resolves to null and the caller can use Mailpit.
 */
import { createServer, type Server, type Socket } from 'node:net'

export interface SunkMessage {
  to: string[]
  /** The raw message (headers and body) as sent. */
  data: string
  subject: string
}

export interface SmtpSink {
  messages: SunkMessage[]
  /** Messages sent to `address`, oldest first. */
  to(address: string): SunkMessage[]
  close(): Promise<void>
}

function serve(socket: Socket, messages: SunkMessage[]): void {
  socket.setEncoding('utf8')
  socket.write('220 test-sink ESMTP\r\n')
  let buffer = ''
  let inData = false
  let data = ''
  let rcpt: string[] = []
  socket.on('data', (chunk: string) => {
    buffer += chunk
    let i: number
    while ((i = buffer.indexOf('\r\n')) >= 0) {
      const line = buffer.slice(0, i)
      buffer = buffer.slice(i + 2)
      if (inData) {
        if (line === '.') {
          inData = false
          const subject = /^Subject: (.*)$/im.exec(data)?.[1]?.trim() ?? ''
          messages.push({ to: rcpt, data, subject })
          rcpt = []
          data = ''
          socket.write('250 OK\r\n')
        } else {
          data += `${line.startsWith('..') ? line.slice(1) : line}\n`
        }
        continue
      }
      const verb = line.slice(0, 4).toUpperCase()
      if (verb === 'EHLO' || verb === 'HELO') socket.write('250 test-sink\r\n')
      else if (verb === 'RCPT') {
        rcpt.push((/<([^>]*)>/.exec(line)?.[1] ?? '').toLowerCase())
        socket.write('250 OK\r\n')
      } else if (verb === 'DATA') {
        inData = true
        socket.write('354 End data with <CR><LF>.<CR><LF>\r\n')
      } else if (verb === 'QUIT') {
        socket.end('221 Bye\r\n')
      } else socket.write('250 OK\r\n') // MAIL, RSET, NOOP
    }
  })
  socket.on('error', () => {})
}

export async function startSmtpSink(port = Number(process.env['SMTP_PORT'] ?? 1025)): Promise<SmtpSink | null> {
  const messages: SunkMessage[] = []
  const sockets = new Set<Socket>()
  const server: Server = createServer((socket) => {
    sockets.add(socket)
    socket.on('close', () => sockets.delete(socket))
    serve(socket, messages)
  })
  const listening = await new Promise<boolean>((resolve) => {
    server.once('error', () => resolve(false))
    server.listen(port, () => resolve(true))
  })
  if (!listening) return null
  return {
    messages,
    to: (address) => messages.filter((m) => m.to.includes(address.toLowerCase())),
    close: () =>
      new Promise<void>((resolve) => {
        for (const s of sockets) s.destroy()
        server.close(() => resolve())
      }),
  }
}
