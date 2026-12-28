import test from "node:test";
import assert from "node:assert/strict";
import {defaultLocalTemplates,validateLocalTemplate} from "./whatsapp-local-templates.js";
test("modelos predefinidos válidos e identificadores únicos",()=>{
  assert.equal(new Set(defaultLocalTemplates.map(t=>t.id)).size,defaultLocalTemplates.length);
  for(const t of defaultLocalTemplates) assert.equal(validateLocalTemplate(t.name,t.body),null);
});
test("valida nome, tamanho e variáveis dos modelos",()=>{
  assert.equal(validateLocalTemplate("Aviso","Olá {nome}"),null);
  for(const [name,body] of [["","Olá"],["Aviso",""],["Aviso","{outro}"],["Aviso","{nome"],["Aviso","a".repeat(2001)],["a".repeat(81),"Olá"]])
    assert.ok(validateLocalTemplate(name,body));
});
