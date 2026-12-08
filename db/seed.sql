CREATE TABLE customers (id integer PRIMARY KEY, name text NOT NULL, city text NOT NULL, email text UNIQUE);
CREATE TABLE products (id integer PRIMARY KEY, name text NOT NULL, price numeric(12,2) NOT NULL CHECK (price >= 0), stock integer NOT NULL DEFAULT 0);
CREATE TABLE orders (id integer PRIMARY KEY, customer_id integer NOT NULL REFERENCES customers(id), status text NOT NULL, ordered_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE order_items (id integer PRIMARY KEY, order_id integer NOT NULL REFERENCES orders(id), product_id integer NOT NULL REFERENCES products(id), quantity integer NOT NULL CHECK (quantity > 0));
INSERT INTO customers VALUES (101,'Aarav Shah','Pune','aarav@example.test'),(102,'Mira Rao','Mumbai','mira@example.test'),(103,'Neel Joshi','Delhi','neel@example.test');
INSERT INTO products VALUES (1,'Mechanical keyboard',4500,24),(2,'Desk lamp',1600,35),(3,'USB-C hub',2900,18);
INSERT INTO orders (id,customer_id,status) VALUES (501,101,'pending'),(502,102,'confirmed');
INSERT INTO order_items VALUES (1,501,1,1),(2,502,2,2);
