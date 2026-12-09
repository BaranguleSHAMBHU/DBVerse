import { requireWorkspace, workspaceState } from './connectionService.js';
import { HttpError } from './authService.js';

// Deliberately limited editor for the seeded synthetic products table. No arbitrary SQL.
export async function updateSampleProduct(input: Record<string, unknown>) {
  const { pool } = requireWorkspace();
  if (!workspaceState.demoWorkspace) throw new HttpError(403, 'Private sample workspace required.');
  const { id, price, stock, expectedPrice, expectedStock, branch } = input ?? {};
  if (branch !== workspaceState.activeBranch)
    throw new HttpError(409, 'Active branch changed. Refresh and try again.');
  if (
    !Number.isInteger(id) ||
    Number(id) <= 0 ||
    typeof price !== 'string' ||
    !/^\d{1,8}(\.\d{1,2})?$/.test(price) ||
    !Number.isInteger(stock) ||
    Number(stock) < 0 ||
    Number(stock) > 1000000 ||
    typeof expectedPrice !== 'string' ||
    !/^\d{1,8}(\.\d{1,2})?$/.test(expectedPrice) ||
    !Number.isInteger(expectedStock) ||
    Number(expectedStock) < 0 ||
    Number(expectedStock) > 1000000
  ) {
    throw new HttpError(400, 'Enter a valid product, price and stock.');
  }
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SET LOCAL application_name = 'dbverse-product-editor'");
    const result = await client.query(
      `UPDATE public.products SET price=$1, stock=$2
      WHERE id=$3 AND price=$4::numeric AND stock=$5 RETURNING id,name,price,stock`,
      [price, stock, id, expectedPrice, expectedStock]
    );
    if (result.rowCount !== 1)
      throw new HttpError(409, 'Product changed or no longer exists. Refresh and try again.');
    await client.query('COMMIT');
    return result.rows[0];
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
