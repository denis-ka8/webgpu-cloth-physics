/**
 * @fileoverview Высокопроизводительный модуль для работы с матрицами 4x4 (Column-Major).
 * Дизайн: Data-Oriented Design (DOD) и процедурные чистые функции.
 * Оптимизация: Полное отсутствие выделения памяти (Zero GC) в рантайме.
 * Все функции оперируют сырыми массивами и числовыми смещениями (offsets).
 */

// Внутренний изолированный Scratchpad для безопасного перемножения матриц
const mat4_temp = new Float32Array(16)

/**
 * Генерация матрицы перспективной проекции (Perspective Projection Matrix)
 * @param {number} fovy - Угол обзора по вертикали в радианах
 * @param {number} aspect - Соотношение сторон вьюпорта (width / height)
 * @param {number} near - Ближняя плоскость отсечения
 * @param {number} far - Дальняя плоскость отсечения
 */
export function mat4_perspective(out, outOff, fovy, aspect, near, far) {
    const f = 1.0 / Math.tan(fovy / 2.0)
    const nf = 1.0 / (near - far)

    out[outOff] = f / aspect
    out[outOff + 1] = 0.0
    out[outOff + 2] = 0.0
    out[outOff + 3] = 0.0

    out[outOff + 4] = 0.0
    out[outOff + 5] = f
    out[outOff + 6] = 0.0
    out[outOff + 7] = 0.0

    out[outOff + 8] = 0.0
    out[outOff + 9] = 0.0
    out[outOff + 10] = (far + near) * nf
    out[outOff + 11] = -1.0

    out[outOff + 12] = 0.0
    out[outOff + 13] = 0.0
    out[outOff + 14] = 2.0 * far * near * nf
    out[outOff + 15] = 0.0
}

/**
 * Генерация матрицы вида камеры (LookAt / View Matrix)
 * @param {Float32Array} eye - Позиция камеры [X, Y, Z]
 * @param {Float32Array} center - Точка, на которую смотрит камера [X, Y, Z]
 * @param {Float32Array} up - Вектор направления "вверх" (обычно VEC3_UP)
 */
export function mat4_lookAt(out, outOff, eye, eyeOff, center, centerOff, up, upOff) {
    const eyex = eye[eyeOff],
        eyey = eye[eyeOff + 1],
        eyez = eye[eyeOff + 2]
    const upx = up[upOff],
        upy = up[upOff + 1],
        upz = up[upOff + 2]
    const zx = center[centerOff],
        zy = center[centerOff + 1],
        zz = center[centerOff + 2]

    // Вычисляем вектор направления Z = normalize(eye - center)
    let z0 = eyex - zx
    let z1 = eyey - zy
    let z2 = eyez - zz
    let len = z0 * z0 + z1 * z1 + z2 * z2
    if (len > 0) {
        len = 1.0 / Math.sqrt(len)
        z0 *= len
        z1 *= len
        z2 *= len
    }

    // Вычисляем вектор X = normalize(cross(up, Z))
    let x0 = upy * z2 - upz * z1
    let x1 = upz * z0 - upx * z2
    let x2 = upx * z1 - upy * z0
    len = x0 * x0 + x1 * x1 + x2 * x2
    if (len > 0) {
        len = 1.0 / Math.sqrt(len)
        x0 *= len
        x1 *= len
        x2 *= len
    }

    // Вычисляем вектор Y = cross(Z, X)
    const y0 = z1 * x2 - z2 * x1
    const y1 = z2 * x0 - z0 * x2
    const y2 = z0 * x1 - z1 * x0

    // Заполняем результирующую Column-Major матрицу вида
    out[outOff] = x0
    out[outOff + 1] = y0
    out[outOff + 2] = z0
    out[outOff + 3] = 0.0

    out[outOff + 4] = x1
    out[outOff + 5] = y1
    out[outOff + 6] = z1
    out[outOff + 7] = 0.0

    out[outOff + 8] = x2
    out[outOff + 9] = y2
    out[outOff + 10] = z2
    out[outOff + 11] = 0.0

    out[outOff + 12] = -(x0 * eyex + x1 * eyey + x2 * eyez)
    out[outOff + 13] = -(y0 * eyex + y1 * eyey + y2 * eyez)
    out[outOff + 14] = -(z0 * eyex + z1 * eyey + z2 * eyez)
    out[outOff + 15] = 1.0
}
