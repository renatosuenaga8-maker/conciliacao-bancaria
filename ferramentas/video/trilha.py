# Trilha instrumental original para o vídeo da conciliação (diferente da do leitor): tom de Ré, piano elétrico suave
# com graves leves, 84 bpm, filtrada para ficar macia. Gerada aqui, sem música de terceiros.
import numpy as np, wave, sys
SR = 48000; dur = float(sys.argv[2]); saida = sys.argv[1]
t = np.arange(int(SR * dur)) / SR
nota = lambda n: 440 * 2 ** ((n - 69) / 12)
# Dmaj7 - Bm7 - Gmaj7 - A6sus, 2 compassos cada
acordes = [[50, 62, 66, 69, 73], [47, 59, 62, 66, 69], [43, 59, 62, 66, 71], [45, 57, 62, 64, 66]]
bat = 60 / 84; comp = 8 * bat
som = np.zeros_like(t)
def piano(f, ta):  # timbre de piano elétrico: fundamental + sino curto
    return (np.sin(2*np.pi*f*ta) + 0.25*np.sin(2*np.pi*2*f*ta)*np.exp(-ta*3) + 0.08*np.sin(2*np.pi*7*f*ta)*np.exp(-ta*12)) * np.exp(-ta*1.1) * np.minimum(1, ta/0.006)
for k in range(int(dur / comp) + 1):
    a = acordes[k % 4]; base = k * comp
    # baixo em mínimas
    for j in range(4):
        s0 = int((base + j * 2 * bat) * SR)
        if s0 >= len(t): break
        s1 = min(len(t), s0 + int(2 * bat * SR)); ta = t[s0:s1] - t[s0]
        som[s0:s1] += 0.45 * np.sin(2*np.pi*nota(a[0])*ta) * np.exp(-ta*0.9) * np.minimum(1, ta/0.02)
    # acorde no 1 e no "e" do 3, como um piano tocado de leve
    for off in (0, 2.5 * bat, 4 * bat, 6.5 * bat):
        s0 = int((base + off) * SR)
        if s0 >= len(t): break
        s1 = min(len(t), s0 + int(3 * SR)); ta = t[s0:s1] - t[s0]
        for n in a[1:]: som[s0:s1] += 0.16 * piano(nota(n), ta)
    # melodia simples de quatro notas por compasso duplo
    mel = [a[3] + 12, a[2] + 12, a[4] + 12, a[3] + 12]
    for j, n in enumerate(mel):
        s0 = int((base + j * 2 * bat + bat) * SR)
        if s0 >= len(t): break
        s1 = min(len(t), s0 + int(2 * SR)); ta = t[s0:s1] - t[s0]
        som[s0:s1] += 0.10 * piano(nota(n), ta)
# filtro passa-baixa simples (deixa o som macio)
y = np.zeros_like(som); a_ = 0.18
for i in range(1, len(som)): y[i] = y[i-1] + a_ * (som[i] - y[i-1])
som = y
fade = np.minimum(1, np.minimum(t / 4.0, (dur - t) / 4.0)) ** 2  # começa do silêncio, devagar
som *= fade; som /= np.max(np.abs(som)) * 1.12
w = wave.open(saida, 'wb'); w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR); w.writeframes((som * 32767).astype(np.int16).tobytes()); w.close()
print('ok')
