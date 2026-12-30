-- ИГА and the historical National Testing Centre are distinct from ОРТ.
INSERT INTO learning_subjects(id,section_id,title,position,status)
VALUES ('iga','state-exams','Итоговая государственная аттестация',3,'draft');
INSERT INTO learning_materials(id,subject_id,source_id,kind,title,language,status,source_url,created_at) VALUES
 ('ref-iga-2026','iga','kg-ministry','reference','ИГА 2026: сообщение министерства','ru','published','https://edu.gov.kg/posts/5024/',0),
 ('ref-nct-history','nct','kg-ministry','reference','НЦТ: историческое положение о тестировании','ru','published','https://edu.gov.kg/media/files/22d9947b-6efc-47a0-b0d3-0a496f16641c.pdf',0);
