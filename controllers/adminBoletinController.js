const db = require('../config/db');



function numeroONull(valor) {
  if (valor === null || valor === undefined || valor === '') {
    return null;
  }

  const numero = Number(valor);
  return Number.isFinite(numero) ? numero : null;
}


function calcularResultadoBoletin(materia) {
  const t1 = numeroONull(materia.t1);
  const t2 = numeroONull(materia.t2);
  const t3 = numeroONull(materia.t3);

  const examenDic = numeroONull(
    materia.examen_dic ?? materia.nota_diciembre
  );

  const examenMar = numeroONull(
    materia.examen_mar ?? materia.nota_marzo
  );

  const trimestres = [t1, t2, t3];

  // Los tres trimestres deben tener promedio.
  const trimestresCompletos = trimestres.every(
    nota => nota !== null
  );

  // Si falta un trimestre, no se calcula promedio final.
  const promedio = trimestresCompletos
    ? trimestres.reduce((total, nota) => total + nota, 0) / 3
    : null;

  const tieneDesaprobado = trimestresCompletos &&
    trimestres.some(nota => nota < 6);

  let notaFinal = null;
  let recupero = false;

  if (trimestresCompletos && tieneDesaprobado) {

    if (examenDic !== null && examenDic >= 6) {
      notaFinal = examenDic;
      recupero = true;

    } else if (examenMar !== null && examenMar >= 6) {
      notaFinal = examenMar;
      recupero = true;
    }

  } else if (trimestresCompletos) {
    notaFinal = Number(promedio.toFixed(2));
  }

  const estado =
    !trimestresCompletos || (tieneDesaprobado && !recupero)
      ? 'EP'
      : 'APROBADO';

  return {
    t1,
    t2,
    t3,
    examen_dic: examenDic,
    examen_mar: examenMar,
    promedio_trimestres: trimestresCompletos
      ? Number(promedio.toFixed(2))
      : null,
    nota_final: notaFinal,
    estado
  };
}




function ordenarAlumnos(alumnos) {
  const comparador = new Intl.Collator('es', {
    numeric: true,
    sensitivity: 'base'
  });

  return alumnos.sort((a, b) => {
    // Primero: curso
    const ordenCurso = comparador.compare(a.curso || '', b.curso || '');

    if (ordenCurso !== 0) {
      return ordenCurso;
    }

    // Segundo: apellido
    const ordenApellido = comparador.compare(
      a.apellido || '',
      b.apellido || ''
    );

    if (ordenApellido !== 0) {
      return ordenApellido;
    }

    // Tercero: nombre
    return comparador.compare(a.alumno || '', b.alumno || '');
  });
}



exports.mostrarBoletines = async (req, res) => {
  const ciclo = req.ciclo;
  const cursoFiltro = req.query.curso || '';

  let sql = `
    SELECT
      v.alumno_id,
      a.nombre,
      a.apellido,
      v.curso,
      COALESCE(om.nombre_mostrar, v.materia) AS materia,
      COALESCE(om.orden, 2147483647) AS orden_materia,
      v.t1,
      v.t2,
      v.t3,
      v.examen_dic,
      v.examen_mar,
      v.nota_final,
      v.estado
    FROM vista_boletines v
    JOIN alumnos a ON a.id = v.alumno_id
    LEFT JOIN orden_materias_boletin om
      ON om.curso_id = v.curso_id
     AND om.materia_id = v.materia_id
    WHERE v.ciclo_id = ?
  `;

  const params = [ciclo];

  if (cursoFiltro) {
    sql += ' AND v.curso = ?';
    params.push(cursoFiltro);
  }

  sql += `
    ORDER BY
      v.curso,
      a.apellido,
      a.nombre,
      orden_materia,
      v.materia
  `;

  try {
    const [rows] = await db.query(sql, params);
    const alumnos = {};

    rows.forEach(r => {
      if (!alumnos[r.alumno_id]) {
        alumnos[r.alumno_id] = {
          id: r.alumno_id,
          alumno: r.nombre,
          apellido: r.apellido,
          curso: r.curso,
          materias: []
        };
      }

      alumnos[r.alumno_id].materias.push({
      materia: r.materia,
      t1: r.t1,
      t2: r.t2,
      t3: r.t3,
      examen_dic: r.examen_dic,
      examen_mar: r.examen_mar,
      nota_final: r.nota_final,
      estado: r.estado
    });
    });

    const alumnosArray = ordenarAlumnos(Object.values(alumnos));

    if (req.xhr) {
      return res.render('parciales/boletinesList', {
        alumnos: alumnosArray,
        layout: false
      });
    }

    return res.render('admin/boletines', {
      alumnos: alumnosArray,
      tipoBusqueda: 'Nombre o DNI',
      idInputBusqueda: 'input-busqueda',
      mostrarFiltroCurso: true,
      cursoSeleccionado: cursoFiltro
    });
  } catch (error) {
    console.error(error);
    return res.status(500).send('Error cargando boletines');
  }
};


exports.buscarBoletines = async (req, res) => {

  const q = req.query.q || '';
  const ciclo = req.ciclo;

  try {

    const [rows] = await db.query(`
      SELECT
    v.alumno_id,
    a.nombre,
    a.apellido,
    v.curso,
    COALESCE(om.nombre_mostrar, v.materia) AS materia,
    COALESCE(om.orden, 2147483647) AS orden_materia,
    v.t1,
    v.t2,
    v.t3,
    v.examen_dic,
    v.examen_mar,
    v.nota_final,
    v.estado
  FROM vista_boletines v
  JOIN alumnos a ON a.id = v.alumno_id
  LEFT JOIN orden_materias_boletin om
    ON om.curso_id = v.curso_id
   AND om.materia_id = v.materia_id
  WHERE v.ciclo_id = ?
    AND (
      a.nombre LIKE ?
      OR a.apellido LIKE ?
      OR a.dni LIKE ?
      OR v.curso LIKE ?
    )
  ORDER BY
    v.curso,
    a.apellido COLLATE utf8mb4_spanish_ci,
    a.nombre,
    orden_materia,
    v.materia
  LIMIT 50
    `,[ciclo, `%${q}%`, `%${q}%`, `%${q}%`, `%${q}%`]);

    const alumnos = {};

    rows.forEach(r => {

      if(!alumnos[r.alumno_id]){
        alumnos[r.alumno_id] = {
          id: r.alumno_id,
          alumno: r.nombre,
          apellido: r.apellido,
          curso: r.curso,
          materias: []
        }
      }

        const resultado = calcularResultadoBoletin(r);

    alumnos[r.alumno_id].materias.push({
      materia: r.materia,
      ...resultado
    });

    });

    res.render('parciales/boletinesList',{
  alumnos: ordenarAlumnos(Object.values(alumnos)),
  layout:false
});

  } catch (error) {
    console.error(error);
    res.status(500).send('Error buscando boletines');
  }

};


exports.imprimirBoletin = async (req, res) => {

  const alumnoId = req.params.alumnoId;
  const ciclo = req.session.ciclo;

  try {

    const [rows] = await db.query(`
  SELECT
    v.*,
    a.nombre,
    a.apellido,
    a.dni,
    a.edad,
    a.tutor,
    COALESCE(om.nombre_mostrar, v.materia) AS materia_mostrar,
    COALESCE(om.orden, 2147483647) AS orden_materia
  FROM vista_boletines v
  JOIN alumnos a ON a.id = v.alumno_id
  LEFT JOIN orden_materias_boletin om
    ON om.curso_id = v.curso_id
   AND om.materia_id = v.materia_id
  WHERE v.alumno_id = ?
    AND v.ciclo_id = ?
    ORDER BY
    v.curso,
    a.apellido COLLATE utf8mb4_spanish_ci,
    a.nombre,
    orden_materia,
    v.materia
  LIMIT 50
`, [alumnoId, ciclo]);

    if(rows.length === 0){
      return res.send('No existe boletín');
    }

    const alumno = {
  id: alumnoId,
  nombre: rows[0].nombre,
  apellido: rows[0].apellido,
  dni: rows[0].dni,
  edad: rows[0].edad,
  curso: rows[0].curso,
  ciclo: ciclo,

  materias: rows.map(r => ({
    materia: r.materia_mostrar,
    ...calcularResultadoBoletin(r)
  }))
};

console.log(
  'DATOS QUE RECIBE LA IMPRESIÓN:',
  alumno.materias.map(m => ({
    materia: m.materia,
    t1: m.t1,
    t2: m.t2,
    t3: m.t3,
    promedio: m.promedio_trimestres,
    nota_final: m.nota_final,
    estado: m.estado
  }))
);
    res.render('admin/imprimir/boletin', {
      alumno,
      layout: false
    });

  } catch(err){
    console.error(err);
    res.status(500).send('Error');
  }

};