# Evaluación de búsqueda

Conjunto anotado de 400–600 consultas. Corre en Cheap tests.

```bash
yarn test:search-eval
```

`queries.json` se regenera con `node scripts/search-eval/build-queries.mjs`. No edita el corpus.

Métricas: recall@10, recall@20, precision@10, precision@20 y entidades.

La consulta obligatoria es «Analisis sobre abrahm el baustista»: «análisis» es modo estudio, no término de búsqueda.
