import importlib.util
import pathlib
import unittest

from playmix_client_matching import plan_playmix_clients

spec=importlib.util.spec_from_file_location('migration',pathlib.Path(__file__).with_name('prepare-first-migration.py'))
m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m)

class SourceTests(unittest.TestCase):
    def test_phone(self):
        for raw in ['11 5555 1234','+54 11 5555-1234','54 9 11 5555 1234','0111555551234']:
            self.assertEqual(m.phone(raw),'5491155551234')
        for raw in ['—',None,'1234','+54 9 280499',822800]:self.assertIsNone(m.phone(raw))
        self.assertEqual(m.phone('55 4199984514'),'554199984514')
    def test_clock(self):
        self.assertEqual(m.clock(0.7708333333333334),'18:30')
        self.assertEqual(m.clock(20),'20:00')
        self.assertEqual(m.clock('9:30hs'),'09:30')
        self.assertIsNone(m.clock('20 o 21:30'))
    def test_blocks_and_incomplete_contact(self):
        sheet=lambda name,values:dict(name=name,cells=[dict(ref=k,v=v) for k,v in values.items()])
        c={}
        for r in range(39,709):c.update({f'A{r}':'Clase Leo',f'C{r}':'—'})
        c.update(A39='Persona Trápaga',C39='11 5555 1234',A40='Persona Trápaga',C40='+54 11 5555 1234')
        w={'reporte_clientes.xlsx':dict(sha256='c',sheets=[sheet('Resumen',c)]),'abonos.xlsx':dict(sha256='a',sheets=[sheet('demo',{'A12':'17 a 18:30hs','B13':'No importar'}),sheet('lunes',{'A12':'17 a 18:30hs','B13':'Persona Trápaga','E13':1155551234,'A5':0.375,'B5':'Especial sin duración','D5':1155551234}),sheet('LISTA DE ESPERA',{'A2':'Nombre','E2':'Martes','F2':20,'E41':'Jueves','F41':'19:00 hrs'})])}
        result=m.prepare(w,{})
        self.assertEqual(result['clients'][0]['status'],'CONFIRMED')
        self.assertEqual(result['clients'][1]['status'],'DUPLICATE')
        self.assertEqual(len(result['abonos']),2)
        ordinary=next(a for a in result['abonos'] if a['cell']=='B13')
        self.assertEqual(ordinary['phone'],'5491155551234')
        self.assertEqual(ordinary['status'],'CONFIRMED')
        self.assertEqual(ordinary['duration'],90)
        self.assertTrue(ordinary['clientSourceKey'].endswith(':Resumen:A39'))
        self.assertEqual(next(a for a in result['abonos'] if a['cell']=='B5')['status'],'REVIEW')
        self.assertEqual(len(result['waitlist']),2)
        self.assertEqual(result['waitlist'][1]['name'],'')
        self.assertEqual(result['waitlist'][1]['times'],['19:00'])
        prior={'customers':[dict(id='prior',name='Persona Trápaga',phone=None)]}
        self.assertEqual(m.prepare(w,prior)['clients'][0]['status'],'REVIEW')
        prior={'customers':[dict(id='prior',name='Otro Trápaga',phone='5491155551235')]}
        self.assertEqual(m.prepare(w,prior)['clients'][0]['status'],'REVIEW')


class PlaymixClientMatchingTests(unittest.TestCase):
    def test_exact_match_only_reuses_id_and_keeps_customer_fields(self):
        existing = [
            {'id': 'win-1', 'name': 'María José Núñez', 'phone': '011 15 5555-1234', 'note': 'Nota WIN'},
            {'id': 'win-2', 'name': 'Juana Núñez', 'phone': '11 5555 1234'},
            {'id': 'win-3', 'name': 'María José Núñez', 'phone': '11 5555 6789'},
        ]
        source = [{'name': '  Mari\u0301a JOSÉ Nu\u0301ñez  ', 'phone': '0054 9 11 5555 1234', 'note': 'Nota externa'}]
        copy = [row.copy() for row in existing]
        plan = plan_playmix_clients(source, existing)
        self.assertEqual(plan['rows'], [{'sourceRow': 1, 'status': 'MATCHED', 'existingCustomerId': 'win-1'}])
        self.assertEqual(existing, copy)
        self.assertEqual(source[0]['note'], 'Nota externa')

    def test_new_duplicates_and_incomplete_rows_do_not_enter_review(self):
        source = [
            {'first_name': 'Silvia', 'last_name': 'Rojas', 'phone': '0 351 15 555-1234'},
            {'name': 'silvia rojas', 'phone': '+54 9 351 555-1234'},
            {'name': 'Silvia Rojas', 'phone': '15 5555-1234'},
            {'name': 'Silvia', 'phone': '11 5555-1234'},
            {'name': 'Antonio Díaz', 'phone': '+54 5555-1234'},
            {'name': 'Andrea Brizuela', 'phone': 'WhatsApp 11 5555 1234'},
        ]
        plan = plan_playmix_clients(source, [])
        self.assertEqual(plan['summary'], {'NEW': 1, 'DUPLICATE': 1, 'INCOMPLETE': 4})
        self.assertEqual(plan['rows'][1], {'sourceRow': 2, 'status': 'DUPLICATE', 'duplicateOf': 1})
        self.assertEqual(plan['rows'][2]['reasons'], ['VALID_PHONE_REQUIRED'])
        self.assertEqual(plan['rows'][3]['reasons'], ['FULL_NAME_REQUIRED'])

    def test_existing_collisions_and_duplicates_require_explicit_review(self):
        source = [
            {'name': 'Ana Pereyra', 'phone': '11 5555 1000'},
            {'name': 'Marta Ríos', 'phone': '11 5555 2000'},
            {'name': 'Lucas Alonso', 'phone': '11 5555 3000'},
            {'name': 'María Sosa', 'phone': '11 5555 4000'},
            {'name': 'Maria Sosa', 'phone': '+54 9 11 5555 4000'},
        ]
        existing = [
            {'id': 'shared', 'name': 'Jorge Ramírez', 'phone': '11 5555 1000'},
            {'id': 'homonym', 'name': 'Marta Ríos', 'phone': ''},
            {'id': 'near', 'name': 'Francisco Alonso', 'phone': '11 5555 3010'},
            {'id': 'exact-b', 'name': 'María Sosa', 'phone': '11 5555 4000'},
            {'id': 'exact-a', 'name': 'María Sosa', 'phone': '11 5555 4000'},
        ]
        rows = plan_playmix_clients(source, existing)['rows']
        self.assertEqual([row['status'] for row in rows], ['REVIEW'] * 4 + ['DUPLICATE'])
        self.assertEqual([row['reasons'][0] for row in rows[:4]], [
            'SAME_PHONE', 'SAME_FULL_NAME', 'NEAR_PHONE_AND_SURNAME', 'MULTIPLE_WIN_MATCHES',
        ])
        self.assertEqual(rows[3]['candidateCustomerIds'], ['exact-a', 'exact-b'])
        self.assertEqual(rows[4]['duplicateOf'], 4)

    def test_incoming_household_shows_only_other_canonical_rows(self):
        source = [
            {'name': 'Sergio Díaz', 'phone': '11 5555 1000'},
            {'name': 'Sergio Díaz', 'phone': '+54 9 11 5555 1000'},
            {'name': 'Mariana Bravo', 'phone': '11 5555 1000'},
        ]
        plan = plan_playmix_clients(source, [])
        self.assertEqual(plan['summary'], {'REVIEW': 2, 'DUPLICATE': 1})
        self.assertEqual(plan['rows'][0]['candidateSourceRows'], [3])
        self.assertEqual(plan['rows'][2]['candidateSourceRows'], [1])

if __name__=='__main__':unittest.main()
