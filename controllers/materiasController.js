const db = require('../config/db');

// =============================================
// MOSTRAR PANTALLA DE MATERIAS
// =============================================
exports.mostrarMaterias = async (req, res) => {
  try {
    const [materias] = await db.query(`
      SELECT id, nombre
      FROM materias
      ORDER BY nombre
    `);

    const [cursos] = await db.query(`
      SELECT id, nombre, orden
      FROM cursos
      ORDER BY orden, nombre
    `);

    res.render('materias', {
      materias,
      cursos,
      mensaje: req.query.msg
    });
  } catch (error) {
    console.error('Error cargando materias:', error);
    res.status(500).send('Error cargando materias');
  }
};

// =============================================
// LISTAR ORDEN DE UN CURSO
// =============================================
exports.mostrarOrdenMaterias = async (req, res) => {
  try {
    const cursoId = Number(req.params.cursoId);

    if (!Number.isInteger(cursoId) || cursoId < 1) {
      return res.status(400).json({
        error: 'Curso inválido'
      });
    }

    const [materias] = await db.query(`
      SELECT
        o.materia_id,
        o.nombre_mostrar,
        o.orden,
        m.nombre AS nombre_original
      FROM orden_materias_boletin o
      JOIN materias m ON m.id = o.materia_id
      WHERE o.curso_id = ?
      ORDER BY o.orden
    `, [cursoId]);

    res.json(materias);
  } catch (error) {
    console.error('Error consultando orden:', error);
    res.status(500).json({
      error: 'Error cargando el orden de materias'
    });
  }
};

// =============================================
// GUARDAR ORDEN DE UN CURSO
// =============================================
exports.guardarOrdenMaterias = async (req, res) => {
  const cursoId = Number(req.params.cursoId);
  const { items } = req.body;

  if (!Number.isInteger(cursoId) || cursoId < 1) {
    return res.status(400).json({
      error: 'Curso inválido'
    });
  }

  if (!Array.isArray(items) || items.length === 0) {
    return res.status(400).json({
      error: 'La lista de materias está vacía'
    });
  }

  const ids = items.map(item => Number(item.materia_id));

  if (
    ids.some(id => !Number.isInteger(id) || id < 1) ||
    new Set(ids).size !== ids.length
  ) {
    return res.status(400).json({
      error: 'Hay materias inválidas o repetidas'
    });
  }

  for (const item of items) {
    if (
      typeof item.nombre_mostrar !== 'string' ||
      !item.nombre_mostrar.trim() ||
      item.nombre_mostrar.trim().length > 255
    ) {
      return res.status(400).json({
        error: 'Cada materia debe tener un nombre válido'
      });
    }
  }

  let conexion;

  try {
    conexion = await db.getConnection();
    await conexion.beginTransaction();

    // Comprobar que el curso existe.
    const [cursos] = await conexion.query(
      'SELECT id FROM cursos WHERE id = ?',
      [cursoId]
    );

    if (cursos.length === 0) {
      await conexion.rollback();
      return res.status(404).json({
        error: 'El curso no existe'
      });
    }

    // Obtener las materias que están configuradas para ese curso.
    const [actuales] = await conexion.query(`
      SELECT materia_id
      FROM orden_materias_boletin
      WHERE curso_id = ?
      FOR UPDATE
    `, [cursoId]);

    const idsActuales = actuales
      .map(item => Number(item.materia_id))
      .sort((a, b) => a - b);

    const idsRecibidos = [...ids].sort((a, b) => a - b);

    // No permitir agregar, quitar o cambiar materias
    // desde este endpoint: solamente reordenarlas.
    if (
      idsActuales.length !== idsRecibidos.length ||
      idsActuales.some((id, i) => id !== idsRecibidos[i])
    ) {
      await conexion.rollback();
      return res.status(400).json({
        error: 'La lista de materias cambió. Recargá la página.'
      });
    }

 // 1. Asignar órdenes temporales únicos a los registros existentes.
// No se elimina ni se inserta ningún registro.
for (let i = 0; i < actuales.length; i++) {
  await conexion.query(
    `UPDATE orden_materias_boletin
     SET orden = ?
     WHERE curso_id = ? AND materia_id = ?`,
    [-(i + 1), cursoId, actuales[i].materia_id]
  );
}

// 2. Actualizar los mismos registros con el orden definitivo
// y el nombre que se mostrará en el boletín.
for (let i = 0; i < items.length; i++) {
  await conexion.query(
    `UPDATE orden_materias_boletin
     SET orden = ?, nombre_mostrar = ?
     WHERE curso_id = ? AND materia_id = ?`,
    [
      i + 1,
      items[i].nombre_mostrar.trim(),
      cursoId,
      ids[i]
    ]
  );
}

    await conexion.commit();

    res.json({
      ok: true,
      mensaje: 'Orden de materias guardado correctamente'
    });
  } catch (error) {
    if (conexion) {
      await conexion.rollback();
    }

    console.error('Error guardando orden:', error);

    res.status(500).json({
      error: 'No se pudo guardar el orden de materias'
    });
  } finally {
    if (conexion) {
      conexion.release();
    }
  }
};

// =============================================
// CREAR MATERIA
// =============================================
exports.crearMateria = async (req, res) => {
  const nombre = String(req.body.nombre || '').trim();

  if (!nombre || nombre.length > 255) {
    return res.status(400).send('Nombre de materia inválido');
  }

  try {
    await db.query(
      'INSERT INTO materias (nombre) VALUES (?)',
      [nombre]
    );

    res.redirect('/admin/materias?msg=Materia creada');
  } catch (error) {
    console.error('Error creando materia:', error);
    res.status(500).send('Error creando materia');
  }
};

// =============================================
// EDITAR MATERIA ORIGINAL
// =============================================
exports.editarMateria = async (req, res) => {
  const id = Number(req.params.id);
  const nombre = String(req.body.nombre || '').trim();

  if (!Number.isInteger(id) || id < 1 ||
      !nombre || nombre.length > 255) {
    return res.status(400).send('Datos inválidos');
  }

  try {
    await db.query(
      'UPDATE materias SET nombre = ? WHERE id = ?',
      [nombre, id]
    );

    res.redirect('/admin/materias?msg=Materia editada');
  } catch (error) {
    console.error('Error editando materia:', error);
    res.status(500).send('Error editando materia');
  }
};

// =============================================
// ELIMINAR MATERIA ORIGINAL
// =============================================
exports.eliminarMateria = async (req, res) => {
  const id = Number(req.params.id);

  if (!Number.isInteger(id) || id < 1) {
    return res.status(400).send('ID inválido');
  }

  try {
    await db.query(
      'DELETE FROM materias WHERE id = ?',
      [id]
    );

    res.sendStatus(200);
  } catch (error) {
    console.error('Error eliminando materia:', error);
    res.status(500).send(
      'No se pudo eliminar. Puede estar asociada a cursos o boletines.'
    );
  }
};