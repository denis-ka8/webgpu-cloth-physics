const GRAVITY_VALUE = -9.81

export class PbdClothModel {
    /**
     * @param {number} segments - Количество подразбиений квадрата (например, 20x20)
     * @param {number} size - Линейный размер стороны ткани
     */
    constructor(sinLoop = false, enableGravity = true, segments = 20, size = 2.0) {
        // Базовые настройки физики (Zero GC)
        this._gravityY = enableGravity ? GRAVITY_VALUE : 0.0
        this.sinLoop = sinLoop
        this._damping = 0.995
        this._pbdIterations = 4

        // Выделяем память под Float32Array буферы (Вызывается 1 раз при старте)
        this._initBuffers(segments, size)
    }

    /**
     * Выделяет плоскую память TypedArray под заданную плотность сетки.
     * Исправление: Ссылки на массивы выделяются строго под физический размер.
     * @private
     */
    _initBuffers(segments, size) {
        this.segments = segments
        this.size = size
        this.vertexCount = (segments + 1) * (segments + 1)
        this.indexCount = segments * segments * 6

        // Регистры базового положения центральной вершины (по умолчанию в центре локальных координат)
        this.centerX = 0.0
        this.centerY = 0.0
        this.centerZ = 0.0

        // --- DOD ПУЛ ФИЗИЧЕСКИХ ДАННЫХ ЧАСТИЦ (SoA) ---
        this.pos = new Float32Array(this.vertexCount * 3)
        this.prevPos = new Float32Array(this.vertexCount * 3)
        this.vel = new Float32Array(this.vertexCount * 3)
        this.invMass = new Float32Array(this.vertexCount)

        // Геометрические буферы WebGL
        this.interleavedBuffer = new Float32Array(this.vertexCount * 8)
        this.indices = new Uint16Array(this.indexCount)

        // Ограничения расстояния (Distance Constraints)
        // Максимальное число связей оцениваем с запасом: структурные + сдвиговые диагонали
        const maxConstraints = (segments + 1) * (segments + 1) * 4
        this._constraints = new Float32Array(maxConstraints * 3)
        this._constraintCount = 0

        // Индекс центральной кинематической вершины кадра
        this._centerVertexId = Math.floor(segments / 2) * (segments + 1) + Math.floor(segments / 2)

        // Рассчитываем кэш индексов 4 угловых вершин
        this._c1Id = 0 // Левый ближний
        this._c2Id = segments // Правый ближний
        this._c3Id = segments * (segments + 1) // Левый дальний
        this._c4Id = (segments + 1) * (segments + 1) - 1 // Правый дальний

        // Запускаем сборку геометрии и пружин
        this.rebuildTopology(size)
    }

    /**
     * Перестраивает сетку пружин и треугольников без уничтожения экземпляра класса.
     * Исправление: Безопасная распаковка векторов углов [X, Y, Z] без строковой мутации.
     */
    rebuildTopology(size, c1 = null, c2 = null, c3 = null, c4 = null) {
        const seg = this.segments
        const halfSize = size * 0.5
        const spacing = size / seg

        // 1. Расчет позиций частиц в SoA
        for (let y = 0; y <= seg; ++y) {
            for (let x = 0; x <= seg; ++x) {
                const id = y * (seg + 1) + x
                const o3 = id * 3
                const o8 = id * 8

                let px = x * spacing - halfSize
                let py = 0.0
                let pz = y * spacing - halfSize

                // ИСПРАВЛЕНИЕ: Двулинейная интерполяция по элементам массивов c1..c4 (Zero GC)
                if (c1 && c2 && c3 && c4) {
                    const tx = x / seg
                    const ty = y / seg

                    // Раскладываем интерполяцию по осям X, Y, Z посимвольно, исключая NaN!
                    px =
                        (1.0 - tx) * (1.0 - ty) * c1[0] +
                        tx * (1.0 - ty) * c2[0] +
                        (1.0 - tx) * ty * c3[0] +
                        tx * ty * c4[0]
                    py =
                        (1.0 - tx) * (1.0 - ty) * c1[1] +
                        tx * (1.0 - ty) * c2[1] +
                        (1.0 - tx) * ty * c3[1] +
                        tx * ty * c4[1]
                    pz =
                        (1.0 - tx) * (1.0 - ty) * c1[2] +
                        tx * (1.0 - ty) * c2[2] +
                        (1.0 - tx) * ty * c3[2] +
                        tx * ty * c4[2]
                }

                this.pos[o3 + 0] = this.prevPos[o3 + 0] = px
                this.pos[o3 + 1] = this.prevPos[o3 + 1] = py
                this.pos[o3 + 2] = this.prevPos[o3 + 2] = pz

                this.invMass[id] = 1.0 // Подвижные по умолчанию

                // Настраиваем UV координаты
                this.interleavedBuffer[o8 + 3] = x / seg
                this.interleavedBuffer[o8 + 4] = y / seg
            }
        }

        // Фиксируем массы углов и кинематического центра
        this.invMass[this._c1Id] = 0.0
        this.invMass[this._c2Id] = 0.0
        this.invMass[this._c3Id] = 0.0
        this.invMass[this._c4Id] = 0.0
        this.invMass[this._centerVertexId] = 0.0

        // 2. Сборка IBO карты треугольников
        let iIdx = 0
        for (let y = 0; y < seg; ++y) {
            for (let x = 0; x < seg; ++x) {
                const row1 = y * (seg + 1)
                const row2 = (y + 1) * (seg + 1)

                const i0 = row1 + x
                const i1 = row1 + x + 1
                const i2 = row2 + x
                const i3 = row2 + x + 1

                this.indices[iIdx + 0] = i0
                this.indices[iIdx + 1] = i2
                this.indices[iIdx + 2] = i1

                this.indices[iIdx + 3] = i1
                this.indices[iIdx + 4] = i2
                this.indices[iIdx + 5] = i3

                iIdx += 6
            }
        }

        // 3. Сборка Distance Constraints
        this._constraintCount = 0
        const addC = (idA, idB) => {
            const o3A = idA * 3
            const o3B = idB * 3
            const dx = this.pos[o3A + 0] - this.pos[o3B + 0]
            const dy = this.pos[o3A + 1] - this.pos[o3B + 1]
            const dz = this.pos[o3A + 2] - this.pos[o3B + 2]

            const cOffset = this._constraintCount * 3
            this._constraints[cOffset + 0] = idA
            this._constraints[cOffset + 1] = idB
            this._constraints[cOffset + 2] = Math.sqrt(dx * dx + dy * dy + dz * dz)
            this._constraintCount++
        }

        for (let y = 0; y <= seg; ++y) {
            for (let x = 0; x <= seg; ++x) {
                const id = y * (seg + 1) + x
                if (x < seg) addC(id, id + 1)
                if (y < seg) addC(id, id + (seg + 1))
                if (x < seg && y < seg) {
                    addC(id, id + (seg + 1) + 1)
                    addC(id + 1, id + (seg + 1))
                }
            }
        }
    }

    /**
     * Динамическое переключение вектора сил гравитации на CPU.
     * Вызывается из ClothNode при клике на чекбокс в PropertyPanel.
     * Оптимизация: Absolute Zero GC.
     *
     * @public
     * @param {boolean} isEnabled - Статус активности гравитации
     */
    toggleGravity(isEnabled) {
        // Изменяем скалярный регистр Y-составляющей силы кадра за 1 такт процессора
        this._gravityY = isEnabled ? GRAVITY_VALUE : 0.0
    }

    /**
     * Внешний O(1) метод динамического изменения координат эпицентра волны.
     * Вызывается из ClothNode, когда пользователь крутит x0, y0, z0 в PropertyPanel.
     * Оптимизация: Absolute Zero GC.
     */
    updateCenterPosition(x, y, z) {
        this.centerX = x
        this.centerY = y
        this.centerZ = z

        // Мгновенно синхронизируем координаты в SoA-массиве, чтобы избежать рывков Верле
        const centerO3 = this._centerVertexId * 3
        this.pos[centerO3 + 0] = this.prevPos[centerO3 + 0] = x
        this.pos[centerO3 + 1] = this.prevPos[centerO3 + 1] = y
        this.pos[centerO3 + 2] = this.prevPos[centerO3 + 2] = z
    }

    /**
     * Точечное O(1) обновление координат конкретного угла из PropertyPanel.
     * Исправление: Мгновенное in-place выравнивание без GC оверхеда.
     */
    updateCornerPosition(cornerIndex, x, y, z) {
        let id = 0
        if (cornerIndex === 1) id = this._c1Id
        else if (cornerIndex === 2) id = this._c2Id
        else if (cornerIndex === 3) id = this._c3Id
        else if (cornerIndex === 4) id = this._c4Id

        const o3 = id * 3
        this.pos[o3 + 0] = this.prevPos[o3 + 0] = x
        this.pos[o3 + 1] = this.prevPos[o3 + 1] = y
        this.pos[o3 + 2] = this.prevPos[o3 + 2] = z
    }

    /**
     * Перевыделяет внутренние массивы, если изменилась плотность сегментов сетки.
     */
    resizeSegments(newSegments, size) {
        this._initBuffers(newSegments, size)
    }

    /**
     * Основной физический шаг симуляции PBD кадра (Вызывается в SceneManager).
     * Выполняет интеграцию Верле, итеративное удовлетворение ограничений расстояния,
     * упаковку данных в WebGL-буфер и динамический расчет сглаженных нормалей.
     *
     * @public
     * @param {number} dt - Дельта времени текущего кадра в секундах
     * @param {number} totalTime - Глобальное системное время в секундах (для закона синуса)
     */
    update(dt, totalTime) {
        // debugger
        if (dt <= 0.0) return
        if (dt > 0.03) dt = 0.03 // Защитное ограничение шага для стабильности Верле

        const count = this.vertexCount
        const pos = this.pos
        const prev = this.prevPos
        const vel = this.vel
        const invM = this.invMass

        // === 1. КИНЕМАТИКА ЦЕНТРА: Движение строго по синусу в вертикальном направлении (Y) ===
        const centerO3 = this._centerVertexId * 3

        // X и Z теперь жестко привязаны к ползункам x0 и z0 из PropertyPanel!
        pos[centerO3 + 0] = this.centerX
        pos[centerO3 + 1] = !this.sinLoop ? this.centerY : this.centerY + Math.sin(totalTime * 7.5) * 0.45
        pos[centerO3 + 2] = this.centerZ

        // Синхронизируем предыдущее положение центральной вершины,
        // чтобы устранить искусственную скорость от жесткой кинематики.
        prev[centerO3 + 0] = pos[centerO3 + 0]
        prev[centerO3 + 1] = pos[centerO3 + 1]
        prev[centerO3 + 2] = pos[centerO3 + 2]

        // === 2. ИНТЕГРАЦИЯ ВЕРЛЕ ДЛЯ СВОБОДНЫХ ЧАСТИЦ (Внешние силы) ===
        for (let i = 0; i < count; i++) {
            if (invM[i] === 0.0) continue // Жестко пропускаем 4 закрепленных угла и центр

            const o3 = i * 3

            // Сохраняем текущее положение как предыдущее перед интеграцией сил кадра
            prev[o3 + 0] = pos[o3 + 0]
            prev[o3 + 1] = pos[o3 + 1]
            prev[o3 + 2] = pos[o3 + 2]

            // Интегрируем силу тяжести: v_y += g * dt
            vel[o3 + 1] += this._gravityY * dt

            // Высокопроизводительное затухание скоростей кадра в регистрах CPU
            vel[o3 + 0] *= this._damping
            vel[o3 + 1] *= this._damping
            vel[o3 + 2] *= this._damping

            // Предсказание новой позиции по Верле: x += v * dt
            pos[o3 + 0] += vel[o3 + 0] * dt
            pos[o3 + 1] += vel[o3 + 1] * dt
            pos[o3 + 2] += vel[o3 + 2] * dt
        }

        // === 3. ИТЕРАЦИОННЫЙ PBD СОЛВЕР ОГРАНИЧЕНИЙ РАССТОЯНИЯ ===
        const constraints = this._constraints
        const cCount = this._constraintCount
        const iterations = this._pbdIterations

        for (let iter = 0; iter < iterations; iter++) {
            for (let c = 0; c < cCount; c++) {
                const cOff = c * 3
                const idA = constraints[cOff + 0]
                const idB = constraints[cOff + 1]
                const restLen = constraints[cOff + 2]

                const wA = invM[idA]
                const wB = invM[idB]
                const wSum = wA + wB
                if (wSum === 0.0) continue // Обе частицы неподвижны

                const o3A = idA * 3
                const o3B = idB * 3

                // Вектор расстояния между двумя связанными частицами ткани
                const dx = pos[o3A + 0] - pos[o3B + 0]
                const dy = pos[o3A + 1] - pos[o3B + 1]
                const dz = pos[o3A + 2] - pos[o3B + 2]

                const currentLen = Math.sqrt(dx * dx + dy * dy + dz * dz) || 0.0001
                // Коэффициент деформации пружины
                const diff = (currentLen - restLen) / currentLen

                // Масштабируем сдвиги пропорционально инверсным массам (PBD Стандарт)
                const offsetX = dx * diff * (wA / wSum)
                const offsetY = dy * diff * (wA / wSum)
                const offsetZ = dz * diff * (wA / wSum)

                // Мгновенная in-place коррекция координат в памяти Float32Array
                if (wA > 0.0) {
                    pos[o3A + 0] -= offsetX
                    pos[o3A + 1] -= offsetY
                    pos[o3A + 2] -= offsetZ
                }
                if (wB > 0.0) {
                    pos[o3B + 0] += dx * diff * (wB / wSum)
                    pos[o3B + 1] += dy * diff * (wB / wSum)
                    pos[o3B + 2] += dz * diff * (wB / wSum)
                }
            }
        }

        // === 4. ОБНОВЛЕНИЕ СКОРОСТЕЙ И УПАКОВКА В ИНТЕРЛИВИРОВАННЫЙ БУФЕР ВЕБГЛ ===
        const invDt = 1.0 / dt
        const buffer = this.interleavedBuffer

        for (let i = 0; i < count; i++) {
            const o3 = i * 3
            const o8 = i * 8

            // Корректируем скорость на основе реального изменения положения: v = (x - x_prev) / dt
            if (invM[i] > 0.0) {
                vel[o3 + 0] = (pos[o3 + 0] - prev[o3 + 0]) * invDt
                vel[o3 + 1] = (pos[o3 + 1] - prev[o3 + 1]) * invDt
                vel[o3 + 2] = (pos[o3 + 2] - prev[o3 + 2]) * invDt
            }

            // Записываем финальные floats координат [XYZ] во входной поток для VRAM видеокарты
            buffer[o8 + 0] = pos[o3 + 0]
            buffer[o8 + 1] = pos[o3 + 1]
            buffer[o8 + 2] = pos[o3 + 2]

            // Полностью обнуляем нормали [NX, NY, NZ] перед дифференциальным пересчетом граней
            buffer[o8 + 5] = 0.0
            buffer[o8 + 6] = 0.0
            buffer[o8 + 7] = 0.0
        }

        // === 5. ДИНАМИЧЕСКИЙ СГЛАЖЕННЫЙ РАСЧЕТ НОРМАЛЕЙ ГРАНЕЙ ТКАНИ ЗА O(N) ===
        // Быстрым сплошным проходом по карте треугольников (IBO) считаем кросс-продукты векторов
        const indices = this.indices
        const indexCount = this.indexCount
        for (let i = 0; i < indexCount; i += 3) {
            const id0 = indices[i + 0]
            const id1 = indices[i + 1]
            const id2 = indices[i + 2]

            const o8_0 = id0 * 8
            const o8_1 = id1 * 8
            const o8_2 = id2 * 8

            // Находим стороны текущего треугольника ткани
            const ax = buffer[o8_1 + 0] - buffer[o8_0 + 0]
            const ay = buffer[o8_1 + 1] - buffer[o8_0 + 1]
            const az = buffer[o8_1 + 2] - buffer[o8_0 + 2]

            const bx = buffer[o8_2 + 0] - buffer[o8_0 + 0]
            const by = buffer[o8_2 + 1] - buffer[o8_0 + 1]
            const bz = buffer[o8_2 + 2] - buffer[o8_0 + 2]

            // Векторное произведение (Cross Product) дает чистую нормаль грани треугольника
            const nx = ay * bz - az * by
            const ny = az * bx - ax * bz
            const nz = ax * by - ay * bx

            // Накапливаем нормали в вершинах (сглаживание нормалей Blender-style)
            buffer[o8_0 + 5] += nx
            buffer[o8_0 + 6] += ny
            buffer[o8_0 + 7] += nz
            buffer[o8_1 + 5] += nx
            buffer[o8_1 + 6] += ny
            buffer[o8_1 + 7] += nz
            buffer[o8_2 + 5] += nx
            buffer[o8_2 + 6] += ny
            buffer[o8_2 + 7] += nz
        }

        // Финальная нормализация сглаженных векторов нормалей для передачи во фрагментную стадию света
        for (let i = 0; i < count; i++) {
            const o8 = i * 8
            const nx = buffer[o8 + 5]
            const ny = buffer[o8 + 6]
            const nz = buffer[o8 + 7]
            const len = Math.sqrt(nx * nx + ny * ny + nz * nz) || 1.0

            buffer[o8 + 5] = nx / len
            buffer[o8 + 6] = ny / len
            buffer[o8 + 7] = nz / len
        }
    }
}
