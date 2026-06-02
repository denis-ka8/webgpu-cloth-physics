/**
 * @fileoverview Глобальные неизменяемые константы-ориентиры для 3D пространства.
 * Выделяются строго один раз при инициализации приложения.
 * Смещение (offset) для них всегда равно 0. Натуральные, чистые массивы для V8.
 */

export const VEC3_ZERO = new Float32Array([0.0, 0.0, 0.0])
export const VEC3_ONE = new Float32Array([1.0, 1.0, 1.0])

export const VEC3_UP = new Float32Array([0.0, 1.0, 0.0]) // +Y (вверх)
export const VEC3_DOWN = new Float32Array([0.0, -1.0, 0.0]) // -Y (вниз)

export const VEC3_RIGHT = new Float32Array([1.0, 0.0, 0.0]) // +X (вправо)
export const VEC3_LEFT = new Float32Array([-1.0, 0.0, 0.0]) // -X (влево)

export const VEC3_FORWARD = new Float32Array([0.0, 0.0, -1.0]) // -Z (вперед в OpenGL/WebGL)
export const VEC3_BACK = new Float32Array([0.0, 0.0, 1.0]) // +Z (назад)

export const QUAT_IDENTITY = new Float32Array([0.0, 0.0, 0.0, 1.0]) // Без вращения
